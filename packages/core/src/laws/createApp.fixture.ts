import type { Act } from "src/laws/types/Act";
import type { Story } from "src/laws/types/Story";
import { createMockJournalStorage } from "src/mock/createMockJournalStorage";
import { createMockSource } from "src/mock/createMockSource";
import { createTestClock } from "src/mock/createTestClock";
import type { CandidateDecision } from "src/types/CandidateDecision";
import type { DriverEmitter } from "src/types/DriverEmitter";
import type { ObservableValue } from "src/types/ObservableValue";
import type { ProviderResult } from "src/types/ProviderResult";
import type { ReleaseIdentity } from "src/types/ReleaseIdentity";
import type { ReleaseScope } from "src/types/ReleaseScope";
import type { RouteBody } from "src/types/RouteBody";
import { Beacon } from "src/utils/Beacon";
import { createReleaseDriver } from "src/utils/createReleaseDriver";
import { createUpdateMechanism } from "src/utils/createUpdateMechanism";
import { minimumBuild } from "src/utils/minimumBuild";
import { newerRoute } from "src/utils/newerRoute";
import { integer } from "src/utils/versions/integer";

/** The build that runs, and stays: nothing here installs anything. */
export const RUNNING = 100;

/** How long an answer of the authority holds, and how far one act moves the clock. */
const HOLDS_FOR = 90_000;
const PASSING = 60_000;

const APPLICATION = "com.example.notes";

type Account = "ada" | "bob";
type Receipt = { kind: "done" };

type Document = {
  binary: CandidateDecision<string>;
  minimum: string;
};

/** One answer of the authority, as a line in a plain list. */
type Answer = { account: Account; build: number; expiresAt: number };

type Run = {
  route: "binary" | "ota";
  command: string;
  settled: boolean;
  settle: (result: ProviderResult<Receipt>) => void;
};

type Call = { controller: AbortController; settled: number };

const createScope = (account: Account): ReleaseScope => ({
  application: APPLICATION,
  environment: "production",
  platform: "android",
  distribution: "google-play",
  partition: account,
});

const identify = (build: number): ReleaseIdentity => ({
  status: "known",
  authority: APPLICATION,
  domain: "android-version-code",
  value: String(build),
});

/** The build an account is offered ends in its own digit, so an answer that went astray is seen. */
export const BUILDS: Record<Account, { newer: number; older: number }> = {
  ada: { newer: 121, older: 91 },
  bob: { newer: 122, older: 92 },
};

/**
 * One application that listens to everything Beacon can tell, with a store
 * route over its own authority, an updater that belongs to one session at a
 * time, a forced upgrade, a draft somebody writes in, and a journal. Each
 * callback has a number, and the one that the story names does something itself.
 */
export const createApp = (inside: Story["inside"]) => {
  const clock = createTestClock({ now: 1_000_000 });
  const mock = createMockSource<Document>({ name: "manifest" });
  const storage = createMockJournalStorage();
  const manager = {};
  const problems: string[] = [];
  const calls: Call[] = [];
  const runs: Run[] = [];
  const heard: { name: string; last: unknown; get: () => unknown }[] = [];
  const answers: Answer[] = [];
  const draft = { isDirty: false, closed: 0 };
  const updater = { open: 0 };
  let emitter: DriverEmitter<RouteBody, RouteBody> | null = null;
  let account: Account = "ada";
  let callbacks = 0;
  let isDisposed = false;

  const handleCallback = () => {
    const at = callbacks;

    callbacks += 1;

    if (inside?.at !== at) {
      return;
    }

    performSafely(inside.act);
  };

  // What the provider is asked for, held until the story answers it.
  const dispatch = (route: Run["route"], command: string) =>
    new Promise<ProviderResult<Receipt>>((resolve) => {
      if (command === "reload") {
        checkDispatch(route);
      }

      runs.push({ route, command, settled: false, settle: resolve });
      handleCallback();
    });

  const beacon = new Beacon({
    clock,
    scope: createScope(account),
    running: {
      boot: { id: "boot-1" },
      native: () => {
        handleCallback();

        return {
          identity: identify(RUNNING),
          label: null,
          raw: { versionCode: String(RUNNING) },
        };
      },
    },
    routes: {
      binary: newerRoute({
        source: mock.source.select((document) => document.binary),
        version: integer(),
        current: (release) => {
          if (release === null) {
            return null;
          }

          return String(release.raw["versionCode"]);
        },
        mechanism: createUpdateMechanism({
          name: "store",
          subject: "native",
          open: () => {
            handleCallback();

            return { native: {}, dispose: handleCallback };
          },
          commands: {
            reload: {
              reference: "offer",
              impacts: ["javascript-restart"],
              binding: "provider-current",
              run: () => dispatch("binary", "reload"),
            },
          },
        }),
      }),
      ota: createReleaseDriver<
        object,
        RouteBody,
        RouteBody,
        {
          download: {
            reference: "none";
            impacts: ["may-activate-on-next-start"];
            binding: "provider-current";
            run: () => Promise<ProviderResult<Receipt>>;
          };
          reload: {
            reference: "prepared";
            impacts: ["javascript-restart"];
            binding: "provider-current";
            run: () => Promise<ProviderResult<Receipt>>;
          };
        }
      >({
        name: "updater",
        subject: "native",
        prepares: true,
        exclusive: manager,
        open: ({ emit }) => {
          updater.open += 1;
          emitter = emit;

          if (updater.open > 1) {
            problems.push("two sessions hold the updater");
          }

          handleCallback();

          return {
            native: {},
            check: async () => {
              handleCallback();

              return { status: "none", reason: "no-decision", detail: null };
            },
            reconcile: async () => {
              handleCallback();
            },
            dispose: () => {
              updater.open -= 1;
              handleCallback();
            },
          };
        },
        commands: {
          download: {
            reference: "none",
            impacts: ["may-activate-on-next-start"],
            binding: "provider-current",
            run: () => dispatch("ota", "download"),
          },
          reload: {
            reference: "prepared",
            impacts: ["javascript-restart"],
            binding: "provider-current",
            run: () => dispatch("ota", "reload"),
          },
        },
      }),
    },
    policy: minimumBuild({
      source: mock.source.select((document) => document.minimum),
    }),
    journal: { storage },
  });

  const binary = beacon.route("binary");
  const ota = beacon.route("ota");

  // Asked when the provider is: whoever writes has made room, and no other restart is under way.
  const checkDispatch = (route: Run["route"]) => {
    if (draft.isDirty) {
      problems.push("a restart over a draft that is not saved");
    }

    if (draft.closed === 0) {
      problems.push("a restart while the draft still takes text");
    }

    const other = route === "ota" ? binary : ota;
    const { operation } = other.state.get();

    if (operation.state === "idle" || operation.command !== "reload") {
      return;
    }

    problems.push("two restarts at a time");
  };

  const listen = (name: string, value: ObservableValue<unknown>) => {
    const entry = { name, last: value.get(), get: value.get };

    heard.push(entry);
    value.subscribe(() => {
      entry.last = value.get();
      handleCallback();
    });
  };

  listen("status", beacon.status);
  listen("running", beacon.running);
  listen("support", beacon.support);
  listen("transitions", beacon.transitions);
  listen("binary", binary.state);
  listen("binary native", binary.native);
  listen("ota", ota.state);
  listen("ota native", ota.native);
  beacon.diagnostics.events.subscribe(handleCallback);

  beacon.disruptions.register({
    name: "draft",
    reserve: () => {
      handleCallback();

      if (draft.isDirty) {
        return { status: "blocked", code: "unsaved-draft" };
      }

      draft.closed += 1;

      return {
        status: "reserved",
        settle: async () => {
          handleCallback();

          return { status: "ready" };
        },
        resume: () => {
          draft.closed -= 1;
          handleCallback();
        },
      };
    },
  });

  const wait = (ask: (signal: AbortSignal) => Promise<unknown>) => {
    const call: Call = { controller: new AbortController(), settled: 0 };

    calls.push(call);
    ask(call.controller.signal).then(
      () => {
        call.settled += 1;
      },
      () => {
        problems.push("a call that rejects");
      },
    );
  };

  const answer = (kind: "newer" | "older") => {
    if (mock.stats().held === 0) {
      return;
    }

    const asked = mock.contexts()[mock.contexts().length - mock.stats().held];
    const asker: Account = asked?.scope.partition === "bob" ? "bob" : "ada";
    const build = BUILDS[asker][kind];
    const expiresAt = clock.now() + HOLDS_FOR;

    // A read that was given up on is not listened to any more.
    if (asked?.signal.aborted === false) {
      answers.push({ account: asker, build, expiresAt });
    }

    mock.resolve({
      document: {
        binary: {
          kind: "candidate",
          release: { identity: identify(build), order: String(build) },
        },
        minimum: String(build),
      },
      expiresAt,
    });
  };

  const settleRun = (result: ProviderResult<Receipt>) => {
    const run = runs.find(({ settled }) => !settled);

    if (run === undefined) {
      return;
    }

    run.settled = true;
    run.settle(result);
  };

  const reload = () => {
    const { observation } = binary.state.get();
    const { prepared } = ota.state.get();

    if (prepared.status === "ready") {
      wait((signal) => ota.reload({ prepared: prepared.value, signal }));
    }

    if (observation.status !== "available") {
      return;
    }

    const { offer } = observation;

    wait((signal) => binary.reload({ offer, signal }));
  };

  const switchAccount = () => {
    if (isDisposed) {
      return;
    }

    const next = account === "ada" ? "bob" : "ada";
    const before = account;

    const known = answers.splice(0);

    // The scope is in force before Beacon tells anybody, so a callback inside of it asks for the next account already, and nothing that was answered before counts any more.
    account = next;

    if (beacon.replaceScope(createScope(next)).status !== "blocked") {
      return;
    }

    account = before;
    answers.push(...known);
  };

  const prepare = () => {
    if (updater.open === 0) {
      return;
    }

    emitter?.prepared({
      status: "ready",
      value: { release: { identity: identify(RUNNING + 1) } },
    });
  };

  const HANDLERS: Record<Act, () => void> = {
    start: () => {
      if (isDisposed) {
        return;
      }

      beacon.start();
    },
    stop: () => beacon.stop(),
    check: () => wait((signal) => beacon.check({ signal })),
    "check after": () =>
      wait((signal) => beacon.check({ signal, mode: "after-current" })),
    "a newer build": () => answer("newer"),
    "an older build": () => answer("older"),
    "no answer": () => {
      if (mock.stats().held === 0) {
        return;
      }

      mock.reject(new Error("The authority is down."));
    },
    "switch account": switchAccount,
    reload,
    download: () => wait((signal) => ota.download({ signal })),
    accept: () => settleRun({ status: "accepted", receipt: { kind: "done" } }),
    refuse: () => settleRun({ status: "cancelled", stage: "consent" }),
    lose: () => settleRun({ status: "indeterminate", reason: "lost" }),
    prepare,
    "give up": () =>
      calls.find(({ settled }) => settled === 0)?.controller.abort(),
    acknowledge: () => {
      binary.acknowledge();
      ota.acknowledge();
    },
    type: () => {
      // A field that is closed takes no text.
      if (draft.closed > 0) {
        return;
      }

      draft.isDirty = true;
    },
    save: () => {
      draft.isDirty = false;
    },
    // No host runs a timer inside of a callback: there the time only passes, and the timers are late.
    time: () => clock.suspend(PASSING),
    "storage hangs": () => {
      storage.holdReads();
      storage.holdWrites();
    },
    "storage answers": () => {
      storage.releaseReads();
      storage.releaseWrites();
    },
    "clear journal": () => wait(() => beacon.clearJournal()),
    dispose: () => {
      isDisposed = true;
      beacon.dispose();
    },
  };

  const performSafely = (act: Act) => {
    try {
      HANDLERS[act]();
    } catch (error) {
      problems.push(`"${act}" threw ${String(error)}`);
    }
  };

  return {
    beacon,
    binary,
    ota,
    clock,
    calls,
    runs,
    heard,
    answers,
    draft,
    updater,
    problems,
    account: () => account,
    callbacks: () => callbacks,
    isDisposed: () => isDisposed,
    perform: (act: Act) => {
      performSafely(act);
    },
    // Time that passes inside of a timer makes the next one late, which is due then all the same.
    runDue: () => {
      clock.advance(0);
      clock.advance(0);
    },
  };
};
