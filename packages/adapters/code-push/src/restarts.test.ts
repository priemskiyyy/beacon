import { Beacon } from "@priemskiyyy/beacon";
import { createTestClock, settle } from "@priemskiyyy/beacon/mock";
import { codePushUpdates } from "src/codePushUpdates";
import { fakeCodePush, HASH_A, SCOPE } from "src/fakeCodePush.fixture";
import { expect, test } from "vitest";

test("a package whose install finished just after a new session opened is still prepared, once that session checks", async () => {
  const fake = fakeCodePush();

  const beacon = new Beacon({
    scope: SCOPE,
    routes: { update: codePushUpdates({ codePush: fake.codePush }) },
    clock: createTestClock({ now: 1_000 }),
  });

  const route = beacon.route("update");

  fake.willCheck(fake.remotePackage(HASH_A));
  beacon.start();
  await route.check();

  const { observation } = route.state.get();

  if (observation.status !== "available") {
    throw new Error("The route has no offer.");
  }

  fake.hold("installs");

  const download = route.download({ offer: observation.offer });

  await settle();
  // The provider remounts while CodePush installs.
  beacon.stop();
  beacon.start();
  await settle();
  fake.release("installs");
  await download;
  await settle();

  // CodePush answers null: the package's hash is the one the device holds now (CodePush.js, react-native-code-push 9.0.1).
  await route.check();
  await settle();

  expect(route.state.get().prepared.status).toBe("ready");
});
