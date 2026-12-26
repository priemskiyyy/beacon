import type { BeaconDiagnosticEventType } from "src/types/BeaconDiagnosticEventType";
import type { BeaconStatus } from "src/types/BeaconStatus";
import type { RuntimePhase } from "src/types/internal/RuntimePhase";
import type { Session } from "src/types/internal/Session";
import type { ObservableValue } from "src/types/ObservableValue";
import {
  DISPOSED_STATUS,
  IDLE_STATUS,
  STOPPED_STATUS,
} from "src/utils/constants/status";
import { createDisposedError } from "src/utils/internal/errors/createDisposedError";
import type { Listeners } from "src/utils/internal/observable/Listeners";
import { ValueStore } from "src/utils/internal/observable/ValueStore";
import { ResourceScope } from "src/utils/internal/runtime/ResourceScope";

type BeaconRuntimeOptions = {
  listeners: Listeners;
  /** Opens what a new session owns; it may reenter, so it checks the session after every outside call. */
  onStart: (session: Session) => void;
  /** Runs once, after the last session has ended. */
  onDispose: () => void;
  record: (type: BeaconDiagnosticEventType) => void;
  /** Runs the work and lets the events it recorded reach their listeners after it, in the order they were recorded, so a listener hears of a change once all of it is made. */
  holdEvents: (work: () => void) => void;
  reportCleanupError: (error: unknown) => void;
};

/** Owns the lifetime: one open session at a time, whose end silences everything that session started. */
export class BeaconRuntime {
  #phase: RuntimePhase = { state: "idle" };
  #sessions = 0;
  // The start that opens the next session as soon as none is open and nothing is halfway.
  #next: (() => void) | null = null;
  // How many openings and cleanups are under way. No session opens inside of one: it would find what the last one still holds, and lose its own to the rest of the work.
  #halfway = 0;
  // Dispose has ended a session that a listener had started again. The next start is refused, or a listener that always starts would keep it from ever ending.
  #ending = false;
  #status: ValueStore<BeaconStatus>;
  #onStart: BeaconRuntimeOptions["onStart"];
  #onDispose: BeaconRuntimeOptions["onDispose"];
  #record: BeaconRuntimeOptions["record"];
  #holdEvents: BeaconRuntimeOptions["holdEvents"];
  #reportCleanupError: BeaconRuntimeOptions["reportCleanupError"];

  status: ObservableValue<BeaconStatus>;

  constructor({
    listeners,
    onStart,
    onDispose,
    record,
    holdEvents,
    reportCleanupError,
  }: BeaconRuntimeOptions) {
    this.#status = new ValueStore(IDLE_STATUS, listeners);
    this.status = this.#status.observable;
    this.#onStart = onStart;
    this.#onDispose = onDispose;
    this.#record = record;
    this.#holdEvents = holdEvents;
    this.#reportCleanupError = reportCleanupError;
  }

  /** The open session, or `null`. */
  getSession = () => {
    if (this.#phase.state !== "running") {
      return null;
    }

    return this.#phase.session;
  };

  /**
   * Opens the session, or answers the stop of the one already open. The stop it
   * answers ends whichever session stands for its start, which a restart keeps,
   * and never one that an independent start opened.
   */
  start = () => {
    const phase = this.#phase;

    if (phase.state === "disposed" || this.#ending) {
      throw createDisposedError();
    }

    if (phase.state === "running") {
      return phase.stop;
    }

    const stop = () => {
      this.#forget(stop);
      this.#end(stop);
    };

    this.#next = stop;
    this.#openNext();

    return stop;
  };

  /** Ends the open session and opens the next for the same start, so the stop that start answered still ends it. Nothing happens without an open session. */
  restart = () => {
    const phase = this.#phase;

    if (phase.state !== "running") {
      return;
    }

    const { stop } = phase;

    // Whoever hears of the end may stop this start for good, start another, which stands, or end the Beacon.
    this.#next = stop;
    this.#end(stop);
    this.#openNext();
  };

  stop = () => {
    const phase = this.#phase;

    this.#next = null;

    if (phase.state !== "running") {
      return;
    }

    phase.stop();
  };

  dispose = () => {
    // A listener of the stopped status may open another session, which ends too.
    while (this.#phase.state === "running") {
      this.#next = null;
      this.#end(this.#phase.stop);
      this.#ending = true;
    }

    // Already disposed, or a cleanup of the last session disposed it.
    if (this.#phase.state === "disposed") {
      return;
    }

    this.#next = null;

    this.#phase = { state: "disposed" };
    this.#status.update(DISPOSED_STATUS);
    this.#status.close();
    this.#onDispose();
  };

  #forget(stop: () => void) {
    if (this.#next !== stop) {
      return;
    }

    this.#next = null;
  }

  // Opens the session that was asked for, now or when what is halfway is done.
  #openNext() {
    const stop = this.#next;

    if (stop === null || this.#halfway > 0 || !this.#isIdle()) {
      return;
    }

    this.#next = null;
    this.#open(stop);
  }

  #open(stop: () => void) {
    this.#sessions += 1;

    const session: Session = {
      id: this.#sessions,
      resources: new ResourceScope(this.#reportCleanupError),
    };

    this.#phase = { state: "running", session, stop };

    // Whoever is called from here on may end this very session: an event's listener, a status listener, the opening itself.
    this.#record("session-started");

    if (!session.resources.isActive()) {
      return;
    }

    this.#status.update(
      Object.freeze({ state: "running", session: session.id }),
    );

    if (!session.resources.isActive()) {
      return;
    }

    this.#work(() => this.#onStart(session));
    this.#openNext();
  }

  #work(work: () => void) {
    this.#halfway += 1;

    try {
      work();
    } finally {
      this.#halfway -= 1;
    }
  }

  // The cleanups run before the stop is published, so a listener that starts the next session finds every resource of this one released.
  #end(stop: () => void) {
    const phase = this.#phase;

    if (phase.state !== "running") {
      return;
    }

    if (phase.stop !== stop) {
      return;
    }

    this.#phase = { state: "idle" };

    // The event is recorded first, and heard after the cleanups: a listener of it that starts the next session or disposes the Beacon finds every resource of this one released, as a listener of the stopped status does.
    this.#holdEvents(() => {
      this.#record("session-stopped");
      this.#work(() => phase.session.resources.dispose());
    });

    // A cleanup that asked for the next session gets it now, and the status that one publishes stands.
    if (this.#next !== stop) {
      this.#openNext();
    }

    if (!this.#isIdle()) {
      return;
    }

    this.#status.update(STOPPED_STATUS);
  }

  #isIdle() {
    return this.#phase.state === "idle";
  }
}
