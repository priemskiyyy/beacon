import type { BeaconStatus } from "@priemskiyyy/beacon";

import { Inspector } from "src/components/Panel/Inspector";
import { PanelControls } from "src/components/Panel/PanelControls";
import { ResizeHandle } from "src/components/Panel/ResizeHandle";
import { useAutoFocus } from "src/hooks/useAutoFocus";
import type { ObservedBeacon } from "src/types/internal/ObservedBeacon";
import type { PanelPosition } from "src/types/internal/PanelPosition";
import type { EventLog } from "src/utils/EventLog";

type DevtoolsPanelProps = {
  beacon: ObservedBeacon;
  status: BeaconStatus;
  log: EventLog;
  isPaused: boolean;
  showRaw: boolean;
  /** False when the panel opened from stored preferences, so mounting never steals focus. */
  autoFocus: boolean;
  position: PanelPosition;
  /** Height when docked to the bottom, width when docked to the right. */
  size: number;
  onSizeChange: (size: number) => void;
  onDock: () => void;
  onTogglePause: () => void;
  onShowRawChange: (enabled: boolean) => void;
  onClose: () => void;
};

/** The open floating panel. Everything it subscribes to lives only while it is open. */
export const DevtoolsPanel = (props: DevtoolsPanelProps) => {
  const focusOnMount = useAutoFocus(props.autoFocus);

  const closeOnEscape = (event: KeyboardEvent) => {
    if (event.key !== "Escape") {
      return;
    }

    event.stopPropagation();
    props.onClose();
  };

  return (
    <aside
      ref={focusOnMount}
      tabIndex={-1}
      class="panel"
      data-position={props.position}
      aria-label="Beacon devtools"
      style={
        props.position === "bottom"
          ? { height: `${props.size}px` }
          : { width: `${props.size}px` }
      }
      onKeyDown={closeOnEscape}
    >
      <ResizeHandle
        position={props.position}
        size={props.size}
        onSizeChange={props.onSizeChange}
      />
      <Inspector
        beacon={props.beacon}
        status={props.status}
        log={props.log}
        isPaused={props.isPaused}
        showRaw={props.showRaw}
        onTogglePause={props.onTogglePause}
        onShowRawChange={props.onShowRawChange}
        controls={
          <PanelControls
            position={props.position}
            onDock={props.onDock}
            onClose={props.onClose}
          />
        }
      />
    </aside>
  );
};
