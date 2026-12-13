import type {
  BeaconDiagnosticCounters,
  BeaconStatus,
} from "@priemskiyyy/beacon";
import type { ParentProps } from "solid-js";

import { BeaconIcon } from "src/components/BeaconIcon";
import { StateBadge } from "src/components/shared/StateBadge";
import { formatStatus } from "src/formatting/formatStatus";

type PanelHeaderProps = ParentProps<{
  status: BeaconStatus;
  counters: BeaconDiagnosticCounters;
  isChecking: boolean;
  showRaw: boolean;
  onCheck: () => void;
  onShowRawChange: (enabled: boolean) => void;
}>;

/** Where the session stands, what Beacon contained, the one action, and after it the controls of the presentation. */
export const PanelHeader = (props: PanelHeaderProps) => (
  <header class="header">
    <BeaconIcon />
    <strong>Beacon</strong>
    <StateBadge state={props.status.state}>
      {formatStatus(props.status)}
    </StateBadge>
    <div class="counters" role="group" aria-label="Diagnostic counters">
      <span
        title="Answers that arrived after their session ended"
        data-alert={props.counters.lateCallbacks > 0}
      >
        late callbacks {props.counters.lateCallbacks}
      </span>
      <span
        title="Listeners that threw"
        data-alert={props.counters.listenerErrors > 0}
      >
        listener errors {props.counters.listenerErrors}
      </span>
      <span
        title="Cleanups that threw"
        data-alert={props.counters.cleanupErrors > 0}
      >
        cleanup errors {props.counters.cleanupErrors}
      </span>
    </div>
    <button
      type="button"
      class="check"
      title="Asks every route's authority once. It needs a running session and never starts one."
      disabled={props.status.state !== "running" || props.isChecking}
      onClick={() => props.onCheck()}
    >
      Check now
    </button>
    <label class="capture">
      <input
        type="checkbox"
        checked={props.showRaw}
        onChange={(event) => props.onShowRawChange(event.currentTarget.checked)}
      />
      Show raw values
    </label>
    {props.children}
  </header>
);
