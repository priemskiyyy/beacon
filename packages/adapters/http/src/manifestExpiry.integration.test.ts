import { Beacon, targetRoute } from "@priemskiyyy/beacon";
import { createUpdateMechanism } from "@priemskiyyy/beacon/adapter";
import { createTestClock } from "@priemskiyyy/beacon/mock";
import { SCOPE } from "src/fakeBackend.fixture";
import { fakeResponse } from "src/standardManifest.fixture";
import { standardManifestSource } from "src/standardManifestSource";
import { expect, test } from "vitest";

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const START = Date.parse("2026-09-27T10:00:00Z");

const check = async (servesNotModified: boolean) => {
  const clock = createTestClock({ now: START });

  const text = JSON.stringify({
    schemaVersion: 1,
    // Thirty days ahead: an authority that says so without an `issuedAt`, which the schema allows.
    expiresAt: new Date(START + 30 * DAY).toISOString(),
    routes: { web: { kind: "target", release: { identity: "build-b" } } },
  });

  const manifest = standardManifestSource({
    url: "/releases.json",
    routes: { web: { kind: "target" } },
    fetch: async (_url, init) => {
      if (servesNotModified && init.headers["if-none-match"] === '"b"') {
        return fakeResponse({ status: 304 });
      }

      return fakeResponse({ text, etag: '"b"' });
    },
  });

  const beacon = new Beacon({
    scope: SCOPE,
    running: {
      boot: { id: "boot-1" },
      web: () => ({
        identity: {
          status: "known",
          authority: SCOPE.application,
          domain: "web-artifact",
          value: "build-a",
        },
        label: null,
        raw: {},
      }),
    },
    routes: {
      web: targetRoute({
        source: manifest.select((document) => document.routes.web),
        mechanism: createUpdateMechanism({
          name: "inert",
          subject: "web",
          open: () => ({ native: {} }),
          commands: {
            go: {
              reference: "offer",
              impacts: ["may-activate-on-next-start"],
              binding: "provider-current",
              run: async () => ({
                status: "accepted",
                receipt: { kind: "gone" },
              }),
            },
          },
        }),
      }),
    },
    clock,
  });

  const route = beacon.route("web");

  beacon.start();
  await beacon.check();

  // The app stays open and checks every hour for 25 hours, and the server confirms the manifest each time.
  for (let hour = 0; hour < 25; hour += 1) {
    clock.advance(HOUR);
    await beacon.check();
  }

  const { observation } = route.state.get();

  if (observation.status !== "available") {
    throw new Error("The route has no offer.");
  }

  const outcome = await route.go({ offer: observation.offer });

  return { freshness: observation.evidence.freshness, outcome: outcome.status };
};

test("an app that checks every hour keeps fresh evidence while the authority's own expiry is days away, when the server answers 200", async () => {
  await expect(check(false)).resolves.toEqual({
    freshness: "fresh",
    outcome: "accepted",
  });
});

test("the same app keeps fresh evidence when the server confirms the same manifest with a 304", async () => {
  await expect(check(true)).resolves.toEqual({
    freshness: "fresh",
    outcome: "accepted",
  });
});

test("a confirmed manifest never holds longer than its authority said", async () => {
  const clock = createTestClock({ now: START });
  const end = START + 36 * HOUR;

  const text = JSON.stringify({
    schemaVersion: 1,
    expiresAt: new Date(end).toISOString(),
    routes: { web: { kind: "none", reason: "up-to-date" } },
  });

  const manifest = standardManifestSource({
    url: "/releases.json",
    routes: { web: { kind: "target" } },
    fetch: async (_url, init) => {
      if (init.headers["if-none-match"] === '"b"') {
        return fakeResponse({ status: 304 });
      }

      return fakeResponse({ text, etag: '"b"' });
    },
  });

  const read = (attempt: number) =>
    manifest.read({
      scope: SCOPE,
      signal: new AbortController().signal,
      attempt,
      clock,
    });

  await expect(read(1)).resolves.toMatchObject({ expiresAt: START + DAY });
  clock.advance(6 * HOUR);
  await expect(read(2)).resolves.toMatchObject({
    expiresAt: START + 30 * HOUR,
  });
  clock.advance(12 * HOUR);
  await expect(read(3)).resolves.toMatchObject({ expiresAt: end });
  clock.advance(48 * HOUR);
  await expect(read(4)).resolves.toMatchObject({ expiresAt: end });
});
