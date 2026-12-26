
import { createWebBeacon } from "src/beacon.fixture";
import { useBeacon } from "src/composables/useBeacon";
import { useTransitions } from "src/composables/useTransitions";
import { BeaconProvider } from "src/context/BeaconProvider";
import { afterEach, expect, test } from "vitest";
import {
  createApp,
  defineComponent,
  h,
  nextTick,
  watch,
} from "vue";

afterEach(() => {
  document.body.replaceChildren();
});

const mount = (setup: () => void) => {
  const { beacon } = createWebBeacon();

  const View = defineComponent(() => {
    setup();

    return () => h("span");
  });

  const app = createApp({
    render: () => h(BeaconProvider, { beacon }, () => h(View)),
  });

  return { beacon, app, show: () => app.mount(document.createElement("div")) };
};

test("a change that a synchronous watcher makes as the ref takes its first live value is not lost", async () => {
  let read = (): string[] => [];

  const { beacon, app, show } = mount(() => {
    const provided = useBeacon();
    const checkpoints = useTransitions(({ checkpoints }) => checkpoints);

    watch(
      checkpoints,
      () => {
        provided.value.reportReady({ checkpoint: "seen" });
      },
      { flush: "sync" },
    );
    read = () => [...checkpoints.value];
  });

  beacon.start();
  beacon.reportReady({ checkpoint: "boot" });
  show();
  await nextTick();

  expect(beacon.transitions.get().checkpoints).toEqual(["boot", "seen"]);
  expect(read()).toEqual(["boot", "seen"]);

  app.unmount();
});
