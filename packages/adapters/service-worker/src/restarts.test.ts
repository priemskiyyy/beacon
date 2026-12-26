import { Beacon } from "@priemskiyyy/beacon";
import type { ReleaseScope } from "@priemskiyyy/beacon";
import { createTestClock, settle } from "@priemskiyyy/beacon/mock";
import {
  fakeContainer,
  fakeRegistration,
  fakeWorker,
} from "src/fakeWorkers.fixture";
import { serviceWorker } from "src/serviceWorker";
import { expect, test } from "vitest";

const SCOPE: ReleaseScope = {
  application: "com.example.notes",
  environment: "production",
  platform: "web",
  distribution: "public-web",
};

const activated = async () => {
  const registration = fakeRegistration({
    active: fakeWorker("activated"),
    waiting: fakeWorker(),
  });

  const reloads = { count: 0 };

  const beacon = new Beacon({
    scope: SCOPE,
    running: { boot: { id: "boot-1" } },
    routes: {
      worker: serviceWorker({
        container: fakeContainer(() => registration),
        target: {
          location: {
            reload: () => {
              reloads.count += 1;
            },
          },
        },
      }),
    },
    clock: createTestClock({ now: 1_000 }),
  });

  beacon.start();
  await settle();
  // The new worker took over; the page was not reloaded.
  registration.activate();

  expect(beacon.route("worker").state.get().prepared.status).toBe("ready");

  return { beacon, reloads, registration };
};

test("a page that signs in after the worker took over still has the reload to offer, since it still runs the old document", async () => {
  const { beacon, reloads } = await activated();

  beacon.replaceScope({ ...SCOPE, partition: "account-2" });
  await settle();
  await beacon.check();

  const { prepared } = beacon.route("worker").state.get();

  expect(prepared.status).toBe("ready");

  if (prepared.status !== "ready") {
    throw new Error("The route has nothing prepared.");
  }

  await beacon.route("worker").reload({ prepared: prepared.value });

  expect(reloads.count).toBe(1);
});

test("a page whose worker was replaced while it was frozen has the reload to offer once its session starts again", async () => {
  const registration = fakeRegistration({ active: fakeWorker("activated") });

  const beacon = new Beacon({
    scope: SCOPE,
    running: { boot: { id: "boot-1" } },
    routes: {
      worker: serviceWorker({ container: fakeContainer(() => registration) }),
    },
    clock: createTestClock({ now: 1_000 }),
  });

  beacon.start();
  await settle();

  registration.active = fakeWorker("activated");

  // The recipe of the page.
  beacon.stop();
  beacon.start();
  await settle();
  await beacon.check();

  expect(beacon.route("worker").state.get().prepared.status).toBe("ready");
});
