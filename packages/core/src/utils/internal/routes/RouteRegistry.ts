import type { BeaconClock } from "src/types/BeaconClock";
import type { CheckOutcome } from "src/types/CheckOutcome";
import type { CheckFailure } from "src/types/internal/CheckFailure";
import type { FeedEntry } from "src/types/internal/FeedEntry";
import type { ReadOptions } from "src/types/internal/ReadOptions";
import type { RouteEntry } from "src/types/internal/RouteEntry";
import type { RouteRegistryOptions } from "src/types/internal/RouteRegistryOptions";
import type { Session } from "src/types/internal/Session";
import type { ObservableValue } from "src/types/ObservableValue";
import type { RouteDefinition } from "src/types/RouteDefinition";
import type { RunningApplication } from "src/types/RunningApplication";
import { boundTimers } from "src/utils/internal/clock/boundTimers";
import { assertUnreachable } from "src/utils/internal/common/assertUnreachable";
import { commitChange } from "src/utils/internal/observable/commitChange";
import type { Transaction } from "src/utils/internal/observable/Transaction";
import { PolicyRecord } from "src/utils/internal/policy/PolicyRecord";
import { DriverRoutes } from "src/utils/internal/routes/DriverRoutes";
import { FeedRoutes } from "src/utils/internal/routes/FeedRoutes";
import { ReferenceLedger } from "src/utils/internal/routes/ReferenceLedger";
import { RouteRecord } from "src/utils/internal/routes/RouteRecord";
import { toCheckOutcome } from "src/utils/internal/routes/toCheckOutcome";

/**
 * Owns every route and the support policy read from them: their published
 * state, and how a change reaches all of them in one commit. What differs by
 * kind of route lives with the kind.
 */
export class RouteRegistry {
  #ledger = new ReferenceLedger();
  #entries = new Map<string, RouteEntry>();
  #running: ObservableValue<RunningApplication>;
  #feeds: FeedRoutes;
  #drivers: DriverRoutes;
  #policy: PolicyRecord;
  #policyFeed: FeedEntry | null;
  #policyFailure: CheckFailure | null = null;
  #timers: BeaconClock;
  #record: RouteRegistryOptions["record"];
  #holdEvents: RouteRegistryOptions["holdEvents"];
  #session: Session | null = null;
  #cancelKept = () => {};

  constructor(options: RouteRegistryOptions) {
    this.#running = options.running;
    this.#timers = boundTimers(options.clock);
    this.#record = options.record;
    this.#holdEvents = options.holdEvents;

    const group = {
      clock: options.clock,
      timeout: options.timeout,
      getScope: options.getScope,
      running: options.running,
      commit: (apply: (transaction: Transaction) => void) =>
        this.#commit(apply),
      record: options.record,
    };

    this.#feeds = new FeedRoutes(group);
    this.#drivers = new DriverRoutes(group);

    for (const [name, definition] of Object.entries(options.definitions)) {
      this.#entries.set(name, this.#createEntry(name, definition, options));
    }

    this.#policy = new PolicyRecord({
      policy: options.policy,
      listeners: options.createListeners(),
      getRoute: (name) => this.#entries.get(name)?.record.state.get(),
      runsWithoutOffer: (name) => this.#runsWithoutOffer(name),
      onFailure: (error, cause) =>
        options.record("policy-failed", { reason: error.code, cause }),
      now: () => options.clock.now(),
    });

    // The policy shares the feed of its source with every route that reads it.
    this.#policyFeed =
      options.policy === null
        ? null
        : this.#feeds.getFeed(options.policy.source.source);
  }

  /** The references this Beacon has minted, for the commands that take them back. */
  getLedger = () => this.#ledger;

  getEntries = () => [...this.#entries.values()];

  /** Opens what every route owns for the session: its mechanism or driver, and the expiry of a document held from before. */
  open = (session: Session) => {
    for (const { runtime } of this.#entries.values()) {
      // A listener told that a route opened may have ended the session: nothing else is opened for it.
      if (!session.resources.isActive()) {
        return;
      }

      runtime.open(session);
    }

    if (!session.resources.isActive()) {
      return;
    }

    this.#feeds.resume(session);
    this.#session = session;
    this.#refreshPolicy();
  };

  /** What is known about support, which is unknown until a policy is accepted. */
  getSupport = () => this.#policy.state;

  hasPolicy = () => this.#policyFeed !== null;

  /** Checks the support policy's source, joining any read of it already under way; `null` without a policy. */
  checkPolicy = async (
    session: Session,
    options: ReadOptions,
  ): Promise<CheckOutcome | null> => {
    if (this.#policyFeed === null) {
      return null;
    }

    return toCheckOutcome(
      await this.#policyFeed.record.read(session, options),
      this.#policyFailure,
    );
  };

  /** Selects again from every document held, since what is running decides what is on offer; every route changes in one commit. */
  reselect = () => {
    this.#commit((transaction) => this.#feeds.reselect(transaction));
  };

  /**
   * Forgets what the scope that ended taught: every document held, what each
   * route observed and prepared and the support evaluated from them. The routes, their mechanisms and the running facts stay.
   */
  reset = () => {
    this.#feeds.reset();
    this.#policyFailure = null;

    this.#commit((transaction) => {
      for (const { record } of this.#entries.values()) {
        record.reset(transaction);
      }

      this.#policy.reset(transaction);
    });
  };

  close = () => {
    for (const { record } of this.#entries.values()) {
      record.close();
    }

    this.#policy.close();
  };

  #createEntry(
    name: string,
    definition: RouteDefinition,
    { clock, createListeners }: RouteRegistryOptions,
  ): RouteEntry {
    const create = (prepares: boolean) =>
      new RouteRecord({
        name,
        prepares,
        ledger: this.#ledger,
        clock,
        createListeners,
      });

    if (definition.kind === "feed") {
      const record = create(false);
      const runtime = this.#feeds.add({ name, record, definition });

      return {
        name,
        subject: definition.mechanism.subject,
        commands: definition.mechanism.commands,
        record,
        runtime,
      };
    }

    if (definition.kind === "driver") {
      const record = create(definition.driver.prepares);

      const runtime = this.#drivers.add({
        name,
        record,
        driver: definition.driver,
      });

      return {
        name,
        subject: definition.driver.subject,
        commands: definition.driver.commands,
        record,
        runtime,
      };
    }

    return assertUnreachable(definition);
  }

  // Open, with a command that takes an offer only when there is one: the provider may still refuse it, as a store handoff does a build of another distribution, and its outcome says why.
  #runsWithoutOffer(name: string) {
    const entry = this.#entries.get(name);

    if (entry === undefined || entry.record.native.get() === null) {
      return false;
    }

    return Object.values(entry.commands).some(
      ({ reference }) => reference === "optional-offer",
    );
  }

  // The support policy reads routes to say which remediation is usable, so it follows every change of one. A selection or a policy that fails is told once every route has the answer: a listener that replaces the scope before would find the rest of it installed into the next one.
  #commit(apply: (transaction: Transaction) => void) {
    commitChange((transaction) =>
      this.#holdEvents(() => {
        apply(transaction);
        this.#updatePolicy(transaction);
      }),
    );
  }

  #updatePolicy(transaction: Transaction) {
    if (this.#policyFeed === null) {
      return;
    }

    const accepted = this.#policyFeed.record.getAccepted();

    this.#policy.update(
      transaction,
      accepted,
      this.#running.get(),
      this.#policyFeed.record.getFailure(),
    );

    if (accepted === null) {
      return;
    }

    this.#watchKept();

    const error = this.#policy.getFailure();

    this.#policyFailure =
      error === null ? null : { attempt: accepted.attempt, error };
  }

  #refreshPolicy = () => {
    if (this.#policy.getKeptExpiry() === null) {
      return;
    }

    this.#commit(() => {});
  };

  // A verdict kept beside a failed evaluation stays in force until its own evidence lapses, and only the newest document has its time watched by its feed.
  #watchKept() {
    this.#cancelKept();

    this.#cancelKept = () => {};

    const session = this.#session;
    const expiresAt = this.#policy.getKeptExpiry();

    if (!session?.resources.isActive()) {
      return;
    }

    const remaining = (expiresAt ?? 0) - this.#timers.now();

    if (remaining <= 0) {
      return;
    }

    try {
      const cancel = this.#timers.setTimer(this.#refreshPolicy, remaining);
      const remove = session.resources.add(cancel);

      this.#cancelKept = () => {
        cancel();
        remove();
      };
    } catch (cause) {
      // Whatever changes next still sees by the clock that the verdict lapsed.
      this.#record("policy-failed", { reason: "POLICY_FAILED", cause });
    }
  }
}
