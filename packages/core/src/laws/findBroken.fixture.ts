import { BUILDS, RUNNING } from "src/laws/createApp.fixture";
import type { App } from "src/laws/types/App";
import type { ReleaseIdentity } from "src/types/ReleaseIdentity";

type Law = { says: string; holds: (app: App) => boolean };

const readBuild = (identity: ReleaseIdentity | null) => {
  if (identity?.status !== "known") {
    return null;
  }

  return Number(identity.value);
};

/** The answers that speak for whoever is there now, out of the plain list of all. */
const listOwnAnswers = ({ answers, account }: App) =>
  answers.filter((answer) => answer.account === account());

const isUnderWay = ({ binary, ota }: App) =>
  [binary, ota].some(({ state }) => state.get().operation.state !== "idle");

/** The simple truth: what the last answer to this account names, when it is newer than what runs. A reader that slept past its own deadline has not said what runs, and then nothing is known to be newer. */
const getOwed = (app: App) => {
  if (app.beacon.running.get().native.state !== "known") {
    return null;
  }

  const build = listOwnAnswers(app).at(-1)?.build ?? RUNNING;

  if (build <= RUNNING) {
    return null;
  }

  return build;
};

/** What the docs promise at every moment, each in the words of a reader. */
const LAWS: Law[] = [
  {
    // docs/routes.md: `newerRoute` offers only what orders newer. docs/scopes.md: what a scope taught is forgotten with it.
    says: "what is offered is the newer build that the last answer to this account names, or nothing",
    holds: (app) => {
      // The end can come between the answer and its installation, and changes nothing after it.
      if (app.isDisposed()) {
        return true;
      }

      const { observation } = app.binary.state.get();

      const offered =
        observation.status === "available"
          ? readBuild(observation.offer.release.identity)
          : null;

      return offered === getOwed(app);
    },
  },
  {
    // docs/support.md: a policy that lapses becomes `unknown`, and a failing check never turns `supported` into `unsupported`.
    says: "a verdict rests on an answer to this account that still holds",
    holds: (app) => {
      const { status } = app.beacon.support.get();

      if (status === "unknown" || app.beacon.status.get().state !== "running") {
        return true;
      }

      const holding = listOwnAnswers(app).filter(
        ({ isBroken, expiresAt }) => !isBroken && expiresAt > app.clock.now(),
      );

      return holding.some(
        ({ build }) => build <= RUNNING === (status === "supported"),
      );
    },
  },
  {
    // docs/support.md: a policy that fails to evaluate reports it. docs/scopes.md: what a scope taught is forgotten with it.
    says: "a policy that cannot be read is one that this account was answered",
    holds: (app) => {
      if (
        app.isDisposed() ||
        app.beacon.support.get().error?.code !== "POLICY_FAILED"
      ) {
        return true;
      }

      return listOwnAnswers(app).some(({ isBroken }) => isBroken);
    },
  },
  {
    // docs/routes.md: `join` shares a read already under way, and `after-current` asks for one trailing read after it.
    says: "the authority is asked one question at a time",
    holds: ({ countReads }) => countReads() <= 1,
  },
  {
    // docs/routes.md: `checking` means that a read is under way.
    says: "a route is checking only while its authority is asked",
    holds: ({ binary, ota, countReads, isDisposed }) => {
      // The end can come between the answer and its installation, and changes nothing after it.
      if (isDisposed()) {
        return true;
      }

      return (
        ota.state.get().check.state !== "checking" &&
        (binary.state.get().check.state === "checking") === countReads() > 0
      );
    },
  },
  {
    // docs/journal.md: `reportReady` records the checkpoint, once.
    says: "every checkpoint that was reported is recorded, in its order",
    holds: ({ beacon, reported }) =>
      beacon.transitions.get().checkpoints.join() === reported.join(),
  },
  {
    // docs/scopes.md: the intents of the journal held in memory are forgotten, and the next session reads the record of its own scope.
    says: "the journal of an account names no build of another",
    holds: (app) => {
      // The last snapshot stays as it was, also when the end came in the middle of a switch.
      if (app.isDisposed()) {
        return true;
      }

      const { latest } = app.beacon.transitions.get();
      const build = readBuild(latest?.intent.target ?? null);

      return (
        build === null ||
        build === RUNNING + 1 ||
        build === BUILDS[app.account()].newer
      );
    },
  },
  {
    // docs/disruptions.md: every reservation is released once, unless a command stays unresolved.
    says: "the draft takes text again when no command is under way",
    holds: (app) => {
      if (app.draft.closed < 0) {
        return false;
      }

      return app.draft.closed === 0 || isUnderWay(app);
    },
  },
  {
    // docs/sessions.md: a running session has its providers open, and one that ended has let go of them.
    says: "every provider is open while a session runs, and none without one",
    holds: ({ beacon, binary, ota, updater }) => {
      const isRunning = beacon.status.get().state === "running";

      return (
        (binary.native.get() !== null) === isRunning &&
        (ota.native.get() !== null) === isRunning &&
        updater.open === (isRunning ? 1 : 0)
      );
    },
  },
  {
    // docs/internals/architecture.md: listeners are notified of every change. docs/sessions.md: callbacks fall silent with the end.
    says: "who listens has heard what a read answers",
    holds: ({ heard, isDisposed }) =>
      isDisposed() || heard.every(({ last, get }) => Object.is(last, get())),
  },
  {
    // docs/sessions.md: dispose ends the Beacon for good. docs/commands.md: every call settles.
    says: "after the end nothing is left",
    holds: (app) => {
      if (!app.isDisposed()) {
        return true;
      }

      return (
        app.beacon.status.get().state === "disposed" &&
        app.clock.pendingTimers() === 0 &&
        app.draft.closed === 0 &&
        app.calls.every(({ settled }) => settled === 1)
      );
    },
  },
];

/** The first promise this application saw broken, or `null`. */
export const findBroken = (app: App): string | null => {
  const [problem] = app.problems;

  if (problem !== undefined) {
    return problem;
  }

  return LAWS.find(({ holds }) => !holds(app))?.says ?? null;
};
