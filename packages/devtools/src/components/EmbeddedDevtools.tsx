import { createSignal } from "solid-js";
import type { Accessor } from "solid-js";

import { Inspector } from "src/components/Panel/Inspector";
import { useObservableValue } from "src/hooks/useObservableValue";
import { useRecording } from "src/hooks/useRecording";
import { embeddedStyles, styles } from "src/styles";
import type { ObservedBeacon } from "src/types/internal/ObservedBeacon";
import type { EventLog } from "src/utils/EventLog";

type EmbeddedDevtoolsProps = {
  beacon: Accessor<ObservedBeacon>;
  log: EventLog;
};

/** The shadow-root application of the embedded panel: the inspector alone, filling its host and recording while mounted. */
export const EmbeddedDevtools = (props: EmbeddedDevtoolsProps) => {
  const { isPaused, togglePause } = useRecording(
    () => props.beacon(),
    props.log,
  );

  // Never stored: a reveal of raw values must not outlive the page that asked for it.
  const [showRaw, setShowRaw] = createSignal(false);
  const status = useObservableValue(() => props.beacon().status);

  return (
    <section class="embedded" aria-label="Beacon devtools">
      <style>
        {styles}
        {embeddedStyles}
      </style>
      <Inspector
        beacon={props.beacon()}
        status={status()}
        log={props.log}
        isPaused={isPaused()}
        showRaw={showRaw()}
        onTogglePause={togglePause}
        onShowRawChange={setShowRaw}
      />
    </section>
  );
};
