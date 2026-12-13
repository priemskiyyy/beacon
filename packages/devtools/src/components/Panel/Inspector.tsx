import type { BeaconStatus } from "@priemskiyyy/beacon";
import { Show, createMemo, createSignal } from "solid-js";
import type { JSX } from "solid-js";

import { Overview } from "src/components/Overview/Overview";
import { PanelHeader } from "src/components/Panel/PanelHeader";
import { RouteDetail } from "src/components/Routes/RouteDetail";
import { RouteList } from "src/components/Routes/RouteList";
import { Timeline } from "src/components/Timeline/Timeline";
import { useEventFilters } from "src/hooks/useEventFilters";
import { useObservableValue } from "src/hooks/useObservableValue";
import type { ObservedBeacon } from "src/types/internal/ObservedBeacon";
import type { RouteView } from "src/types/internal/RouteView";
import type { EventLog } from "src/utils/EventLog";

type InspectorProps = {
  beacon: ObservedBeacon;
  status: BeaconStatus;
  log: EventLog;
  isPaused: boolean;
  showRaw: boolean;
  onTogglePause: () => void;
  onShowRawChange: (enabled: boolean) => void;
  /** What the presentation adds at the end of the header, such as the floating panel's dock and close buttons. */
  controls?: JSX.Element;
};

/** The header and the body that every presentation shows. Everything it subscribes to lives only while it is shown. */
export const Inspector = (props: InspectorProps) => {
  const events = useObservableValue(() => props.log);
  const filters = useEventFilters(events);
  const [isChecking, setIsChecking] = createSignal(false);
  const diagnostics = useObservableValue(() => props.beacon.diagnostics);

  const views = createMemo(() =>
    props.beacon.routeNames.map((name): RouteView => ({
      name,
      route: props.beacon.route(name),
    })),
  );

  // The selection names a route; the Beacon says whether it still exists.
  const selected = () => {
    const name = filters.current().route;

    return views().find((view) => view.name === name) ?? null;
  };

  // The button is disabled while a check runs, but a click that is dispatched to it anyway must not start another.
  const checkNow = () => {
    if (isChecking()) {
      return;
    }

    setIsChecking(true);

    const finish = () => setIsChecking(false);

    // The only action: one check, which never rejects and never starts a session.
    props.beacon.check({ reason: "manual" }).then(finish, finish);
  };

  return (
    <>
      <PanelHeader
        status={props.status}
        counters={diagnostics().counters}
        isChecking={isChecking()}
        showRaw={props.showRaw}
        onCheck={checkNow}
        onShowRawChange={props.onShowRawChange}
      >
        {props.controls}
      </PanelHeader>
      <div class="body">
        <RouteList
          views={views()}
          selected={filters.current().route}
          onSelect={(route) => filters.update({ route })}
        />
        <div class="main">
          <Show
            when={selected()}
            fallback={
              <Overview beacon={props.beacon} showRaw={props.showRaw} />
            }
          >
            {(view) => (
              <RouteDetail
                view={view()}
                showRaw={props.showRaw}
                onClose={() => filters.update({ route: null })}
              />
            )}
          </Show>
          <Timeline
            events={events()}
            filters={filters}
            isPaused={props.isPaused}
            onTogglePause={props.onTogglePause}
            onClear={props.log.clear}
          />
        </div>
      </div>
    </>
  );
};
