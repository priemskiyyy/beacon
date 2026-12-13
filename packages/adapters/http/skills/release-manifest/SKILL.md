---
name: release-manifest
description: "Use when a Beacon (@priemskiyyy/beacon) reads release decisions over HTTP with @priemskiyyy/beacon-http: standardManifestSource({ url, routes, fetch, headers, name, limits }) for a releases.json a build writes, the standard manifest schema (schemaVersion 1, target and candidate routes, identity text or long form, support facts, decisionRevision, expiresAt), serving it with Cache-Control no-cache and an ETag, http({ name, fetch }) for your own client with HttpAnswer (document, validator, not-modified, expiresAt, holdsFor), readStandardManifest and parseStandardManifest. Covers precached or CDN-cached manifests, redirects, catching errors into none, and parsing JSON by hand."
metadata:
  purpose: "Teach the HTTP release source: one standard manifest a static host can serve or a release service can sign, read with validators and freshness, and a door for an existing client that keeps transport and validation in the application."
  type: core
  library: "@priemskiyyy/beacon-http"
  library_version: "0.1.0"
sources:
  - src/standardManifestSource.ts
  - src/http.ts
  - src/readStandardManifest.ts
  - priemskiyyy/beacon:docs/http.md
requires:
  - "@priemskiyyy/beacon#declare-beacon"
---

# Read a release manifest over HTTP

Read declare-beacon first. `@priemskiyyy/beacon-http` makes a manifest a release source. `standardManifestSource` fetches and validates the standard manifest from a URL; `http` wraps a client you already have.

## Setup

```ts
import { targetRoute } from "@priemskiyyy/beacon";
import { browserReload } from "@priemskiyyy/beacon-browser";
import { standardManifestSource } from "@priemskiyyy/beacon-http";

const releases = standardManifestSource({
  url: "/releases.json",
  routes: { web: { kind: "target" } },
});

export const web = targetRoute({
  source: releases.select((manifest) => manifest.routes.web),
  mechanism: browserReload(),
});
```

The build writes the file next to the app with the id it just shipped:

```json
{
  "schemaVersion": 1,
  "routes": {
    "web": { "kind": "target", "release": { "identity": "a91b44e" } }
  }
}
```

A text `identity` on a target route means authority `scope.application` and domain `web-artifact`, which is what `webBuild` reads, so the two compare. `{ "kind": "none", "reason": "up-to-date" }` offers nothing. The source fetches with `cache: "no-cache"`, sends the held `ETag` as `If-None-Match`, dates the answer with the Beacon's clock and refuses anything that is not a valid manifest for the scope.

| Option    | Meaning                                                                                                               |
| --------- | --------------------------------------------------------------------------------------------------------------------- |
| `url`     | where the manifest is served                                                                                          |
| `routes`  | each route read: `{ kind: "target" }` or `{ kind: "candidate", order }` with order `text` or `integer`, plus `domain` |
| `fetch`   | a client of your own (tests, auth, React Native redirect checks); global `fetch` by default                           |
| `headers` | sent with every request, such as authorization                                                                        |
| `name`    | diagnostics name, `manifest` by default                                                                               |
| `limits`  | `bytes` (262,144), `lifetime` (86,400,000 ms), `skew` (300,000 ms)                                                    |

## Core Patterns

### Serve it fresh

- `Content-Type: application/json` (or `+json`), `Cache-Control: no-cache` or `max-age=0, must-revalidate`, and an `ETag`; a `304` renews what the source holds.
- Same origin, no redirect: a redirected response fails with `SOURCE_FAILED`.
- Keep it out of a service worker's precache, or it reports the build current when the worker installed.
- Without `expiresAt` in the file, evidence holds for `limits.lifetime` (24 hours) from each confirmed read.

### Declare candidate routes for binaries

```ts
import { newerRoute } from "@priemskiyyy/beacon";
import { integer } from "@priemskiyyy/beacon/versions";
import { appStoreHandoff } from "@priemskiyyy/beacon-app-store";
import { standardManifestSource } from "@priemskiyyy/beacon-http";
import { Linking } from "react-native";

const releases = standardManifestSource({
  url: "https://updates.example.com/ios.json",
  routes: {
    binary: { kind: "candidate", order: "integer", domain: "ios-build" },
  },
});

export const binary = newerRoute({
  source: releases.select((manifest) => manifest.routes.binary),
  version: integer(),
  current: (release) => {
    const identity = release?.identity;

    return identity?.status === "known"
      ? Number.parseInt(identity.value, 10)
      : null;
  },
  mechanism: appStoreHandoff({ appId: "284882215", linking: Linking }),
});
```

A candidate route has no default `domain`: name it (`android-version-code`, `ios-build`) or write identities in long form `{ "status": "known", "authority", "domain", "value" }`. `order: "integer"` pairs with `integer()`, `order: "text"` with a string strategy such as `semver()`. A decision of the other kind is `INVALID_DOCUMENT`.

### Add what a release service can write

Optional fields, each judged when present: `issuedAt`/`expiresAt` (an expired copy, or one whose `expiresAt` is more than `limits.lifetime` after its `issuedAt`, is refused; an `expiresAt` without `issuedAt` is capped at `limits.lifetime` from the read), `decisionRevision` (`{ kind: "ordered", domain, epoch, value }`: a late older copy is `REVISION_REGRESSION`), and `application`/`environment`/`platform`/`distribution` (a manifest for another scope is refused whole). The `support` facts feed a support policy through `releases.select((manifest) => manifest.support)` (support-policy skill).

### Wrap your own client with `http`

```ts
import type { NoneDecision, TargetDecision } from "@priemskiyyy/beacon";
import { http } from "@priemskiyyy/beacon-http";
import type { HttpAnswer } from "@priemskiyyy/beacon-http";

type Releases = { web: TargetDecision | NoneDecision };

declare const parseReleases: (input: unknown) => Releases;

export const releases = http({
  name: "release-api",
  fetch: async ({ signal, validator }): Promise<HttpAnswer<Releases>> => {
    const response = await fetch("/api/releases", {
      signal,
      headers: validator === null ? {} : { "if-none-match": validator },
    });

    if (response.status === 304) {
      return { status: "not-modified" };
    }

    if (!response.ok) {
      throw new Error(`Release API answered ${response.status}`);
    }

    const etag = response.headers.get("etag");

    return {
      document: parseReleases(await response.json()),
      ...(etag === null ? {} : { validator: etag }),
    };
  },
});
```

`fetch` gets `{ scope, signal, attempt, clock, validator }`, where `validator` is the one held for this scope or `null`. Answer a validated `document` (plus `validator`, `revision`, `digest`, `issuer`, `expiresAt`), or `{ status: "not-modified" }`, which renews the held document: its expiry stays unless you give a new `expiresAt`, and a held answer that had a `holdsFor` window starts that window again. A thrown `BeaconError` keeps its code; any other error is `SOURCE_FAILED`. Beacon trusts the types, so validate first. For the standard schema over your own request, return `readStandardManifest({ response, scope, routes, now: clock.now() })`; for text you already hold, `parseStandardManifest({ text, scope, routes, now })`.

| Response                                                           | Result             |
| ------------------------------------------------------------------ | ------------------ |
| `200` JSON                                                         | parsed             |
| `304`                                                              | `not-modified`     |
| `204`, `404`, `401`, `403`, `429`, `5xx`, redirect                 | `SOURCE_FAILED`    |
| not JSON (login page), empty, too big, wrong schema/scope, expired | `INVALID_DOCUMENT` |

## Common Mistakes

### HIGH: Catching a failed request into "no release"

Wrong:

```ts
import type { NoneDecision, TargetDecision } from "@priemskiyyy/beacon";
import { http } from "@priemskiyyy/beacon-http";

type Releases = { web: TargetDecision | NoneDecision };

export const releases = http<Releases>({
  fetch: async ({ signal }) => {
    try {
      const response = await fetch("/api/releases", { signal });

      return { document: (await response.json()) as Releases };
    } catch {
      return { document: { web: { kind: "none", reason: "offline" } } };
    }
  },
});
```

Correct: let the error propagate (or throw on a non-2xx status) and validate the body instead of casting. A `none` from a `catch` tells every route the authority has nothing on offer, hiding outages; a rejection fails the check and keeps the last accepted observation. Source: docs/http.md#your-own-client.

### HIGH: A manifest cached by a CDN or precached by a service worker

A cached file offers the build that was current when it was cached, and the client's `cache: "no-cache"` does not reach a CDN or a worker. Serve `Cache-Control: no-cache` with an `ETag` and exclude the manifest from precaching. Source: docs/http.md#serve-it-so-that-it-is-fresh.

### HIGH: Two sources for one manifest

Calling `standardManifestSource` once for the route and again for the policy makes two reads that can see two deploys. Create one and `select` a view for each consumer. Source: docs/routes.md#sources.

### MEDIUM: A redirecting URL

`/releases.json` that 301s to a CDN fails with `SOURCE_FAILED`. Point `url` at the final same-origin address. React Native's own `fetch` cannot report redirects; compare `response.url` in a `fetch` you pass. Source: docs/http.md#redirects-on-react-native.

### MEDIUM: Expecting `Retry-After` to be honored

A `429` fails the read like any failure. Configure `backoff` on `checkOn` (check-triggers). Source: docs/http.md#not-included.

## Completion

- One manifest source per URL, shared through `select` by every route and the policy.
- The host serves the file as JSON with `Cache-Control: no-cache`, an `ETag`, no redirect and no precache.
- A custom client validates the body, throws on failure and answers `not-modified` for `304`.
