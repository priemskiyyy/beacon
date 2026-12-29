---
name: release-manifest
description: "Use when a Beacon (@priemskiyyy/beacon) should learn about new releases from a JSON file or a release API with @priemskiyyy/beacon-http: writing a releases.json at build time, serving it so clients never see a stale copy, offering newer store builds from it, adding expiry, revisions and scope from a release service, or wrapping an HTTP client you already have. Not for reloading the page into the new build (web-reload)."
metadata:
  purpose: "Teach the HTTP release source: one standard manifest a static host can serve or a release service can sign, read with validators and freshness, and a door for an existing client that keeps transport and validation in the application."
  type: core
  library: "@priemskiyyy/beacon-http"
  library_version: "0.2.0"
sources:
  - src/standardManifestSource.ts
  - src/http.ts
  - src/readStandardManifest.ts
  - priemskiyyy/beacon:docs/http.md
requires:
  - "@priemskiyyy/beacon#declare-beacon"
---

# Read a release manifest over HTTP

Read declare-beacon first. `@priemskiyyy/beacon-http` makes a manifest a release source, in two ways:

- `standardManifestSource` fetches and validates the standard manifest from a URL;
- `http` wraps a client you already have.

## Rules

- Create one source per manifest, and `select` a view for each route and for the policy (Setup).
- Serve the manifest fresh: JSON with `Cache-Control: no-cache` and an `ETag`, from the same origin, outside every precache (Serve the manifest fresh).
- A candidate route names its `domain` and an `order` that matches its version strategy (Offer newer store builds from the manifest).
- With your own client, parse the body, throw on a failed response and answer `not-modified` for a `304` (Wrap your own client with `http`).
- Never turn a failed request into a `none` decision: let the check fail (Wrap your own client with `http`).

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

The build writes the file next to the app, with the id it just shipped:

```json
{
  "schemaVersion": 1,
  "routes": {
    "web": { "kind": "target", "release": { "identity": "a91b44e" } }
  }
}
```

- A text `identity` on a target route means the authority `scope.application` and the domain `web-artifact`. That is what `webBuild` reads, so the two compare.
- A route written as `{ "kind": "none", "reason": "up-to-date" }` offers nothing.
- The source fetches with `cache: "no-cache"` and sends the `ETag` it holds as `If-None-Match`. A server on another origin allows that header with `Access-Control-Allow-Headers: If-None-Match`; without it every read is a whole one.
- It dates the answer with the Beacon's clock, and refuses anything that is not a valid manifest for the scope.

| Option    | What it is                                                                                           |
| --------- | ---------------------------------------------------------------------------------------------------- |
| `url`     | Where the manifest is served.                                                                        |
| `routes`  | The routes to read, each a target or a candidate (Offer newer store builds from the manifest).       |
| `fetch`   | A client of your own, for tests, auth or redirect checks in React Native. Global `fetch` by default. |
| `headers` | Headers sent with every request, such as authorization.                                              |
| `name`    | The name in diagnostics. `manifest` by default.                                                      |
| `limits`  | The three limits below.                                                                              |

| Limit      | Default                  | What it bounds                                                                             |
| ---------- | ------------------------ | ------------------------------------------------------------------------------------------ |
| `bytes`    | 262,144                  | The size of a document.                                                                    |
| `lifetime` | 86,400,000 ms (24 hours) | The time from `issuedAt` to `expiresAt`, and the window of a manifest without `expiresAt`. |
| `skew`     | 300,000 ms (5 minutes)   | How far ahead of the Beacon's clock a manifest may be issued.                              |

### What a response turns into

| Response                                                                               | Result              |
| -------------------------------------------------------------------------------------- | ------------------- |
| `200` with JSON                                                                        | the parsed manifest |
| `304`                                                                                  | `not-modified`      |
| `204`, `404`, `401`, `403`, `429`, any `5xx`, or a redirect                            | `SOURCE_FAILED`     |
| not JSON (such as a login page), empty, too big, the wrong schema or scope, or expired | `INVALID_DOCUMENT`  |

## Core Patterns

### Serve the manifest fresh

Use these response headers on the host or CDN that serves the file.

```http
HTTP/1.1 200 OK
Content-Type: application/json
Cache-Control: no-cache
ETag: "a91b44e"
```

- The type can also be another `+json` type. `max-age=0, must-revalidate` works in place of `no-cache`.
- A `304` renews what the source holds.
- Serve it from the same origin with no redirect: a redirected response fails with `SOURCE_FAILED`.
- Keep it out of a service worker's precache, or it reports the build that was current when the worker installed. Without `expiresAt` in the file, evidence holds for `limits.lifetime`, 24 hours, from each confirmed read.

### Offer newer store builds from the manifest

Use a candidate route when the manifest names binaries, such as the newest App Store build.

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

- A candidate route has no default `domain`. Name it, such as `android-version-code` or `ios-build`, or write each identity in long form.
- The long form is `{ "status": "known", "authority", "domain", "value" }`.
- `order: "integer"` pairs with `integer()`. `order: "text"` pairs with a string strategy such as `semver()`.
- A decision of the other kind is `INVALID_DOCUMENT`.

### Add what a release service can write

Use these optional fields when a service, not a static build step, writes the manifest.

```json
{
  "schemaVersion": 1,
  "application": "com.example.notes",
  "environment": "production",
  "platform": "web",
  "distribution": "public-web",
  "decisionRevision": {
    "kind": "ordered",
    "domain": "notes-web-deployments",
    "epoch": "production-v1",
    "value": "208"
  },
  "issuedAt": "2026-09-27T10:00:00Z",
  "expiresAt": "2026-09-27T10:10:00Z",
  "routes": {
    "web": { "kind": "target", "release": { "identity": "a91b44e" } }
  }
}
```

- Each field is judged when present. A manifest for another scope is refused whole.
- An expired copy is refused, and so is one whose `expiresAt` is more than `limits.lifetime` after its `issuedAt`. An `expiresAt` without `issuedAt` is capped at `limits.lifetime` from the read.
- A late copy with an older `decisionRevision` is `REVISION_REGRESSION`.
- The `support` facts feed a support policy through `releases.select((manifest) => manifest.support)` (support-policy skill).

### Wrap your own client with `http`

Use this when the app already has a request client, or the release API is not the standard manifest.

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

| `fetch` gets | What it is                                                      |
| ------------ | --------------------------------------------------------------- |
| `scope`      | The scope the answer must speak for.                            |
| `signal`     | The signal that aborts once nobody waits for the read.          |
| `attempt`    | The number of the attempt.                                      |
| `clock`      | The Beacon's clock. Read the time from it, never from the host. |
| `validator`  | The validator held for this scope, or `null`.                   |

| The answer carries | What it is                                                                 |
| ------------------ | -------------------------------------------------------------------------- |
| `document`         | The parsed document. Required, unless the answer is `not-modified`.        |
| `validator`        | The `ETag` to send back as `If-None-Match` next time.                      |
| `revision`         | The decision's revision, which refuses a late older copy.                  |
| `digest`           | A fingerprint of the decision, which tells a renewal from a conflict.      |
| `issuer`           | Who issued the decision.                                                   |
| `expiresAt`        | When the answer stops holding, in epoch milliseconds.                      |
| `holdsFor`         | The window in milliseconds, when the backend claimed no expiry of its own. |

- Beacon trusts the types, so parse the `document` before answering it.
- `{ status: "not-modified" }` renews the held document. Its expiry stays unless you give a new `expiresAt`, and a held answer that had a `holdsFor` window starts that window again.
- A thrown `BeaconError` keeps its code, and any other error is `SOURCE_FAILED`. For the standard schema over your own request, return `readStandardManifest({ response, scope, routes, now: clock.now() })`. For text you already hold, call `parseStandardManifest({ text, scope, routes, now })`.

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

Correct:

```ts
import type { NoneDecision, TargetDecision } from "@priemskiyyy/beacon";
import { http } from "@priemskiyyy/beacon-http";

type Releases = { web: TargetDecision | NoneDecision };

declare const parseReleases: (input: unknown) => Releases;

export const releases = http({
  fetch: async ({ signal }) => {
    const response = await fetch("/api/releases", { signal });

    if (!response.ok) {
      throw new Error(`Release API answered ${response.status}`);
    }

    return { document: parseReleases(await response.json()) };
  },
});
```

A `none` from a `catch` tells every route that the authority has nothing on offer, which hides outages. A rejection fails the check and keeps the last accepted observation, and parsing replaces the cast. Source: docs/http.md#your-own-client.

### HIGH: A manifest cached by a CDN or precached by a service worker

Wrong:

```http
HTTP/1.1 200 OK
Content-Type: application/json
Cache-Control: public, max-age=3600
```

Correct:

```http
HTTP/1.1 200 OK
Content-Type: application/json
Cache-Control: no-cache
ETag: "a91b44e"
```

A cached file offers the build that was current when it was cached, and the client's `cache: "no-cache"` reaches neither a CDN nor a worker. Serve these headers and exclude the manifest from precaching. Source: docs/http.md#serve-it-so-that-it-is-fresh.

### HIGH: Two sources for one manifest

Wrong:

```ts
import { standardManifestSource } from "@priemskiyyy/beacon-http";

export const updates = standardManifestSource({
  url: "/releases.json",
  routes: { web: { kind: "target" } },
}).select((manifest) => manifest.routes.web);

export const support = standardManifestSource({
  url: "/releases.json",
  routes: { web: { kind: "target" } },
}).select((manifest) => manifest.support);
```

Correct:

```ts
import { standardManifestSource } from "@priemskiyyy/beacon-http";

const releases = standardManifestSource({
  url: "/releases.json",
  routes: { web: { kind: "target" } },
});

export const updates = releases.select((manifest) => manifest.routes.web);

export const support = releases.select((manifest) => manifest.support);
```

Two sources make two reads, which can see two deploys. Create one source and `select` a view for each consumer. Source: docs/routes.md#sources.

### MEDIUM: A redirecting URL

A `/releases.json` that answers 301 to a CDN fails with `SOURCE_FAILED`. Point `url` at the final same-origin address. React Native's own `fetch` cannot report redirects, so compare `response.url` in a `fetch` you pass. Source: docs/http.md#redirects-on-react-native.

### MEDIUM: Expecting `Retry-After` to be honored

A `429` fails the read like any other failure. Configure `backoff` on `checkOn` (check-triggers). Source: docs/http.md#not-included.

## Completion

- Search for `standardManifestSource(` and `http(`: each manifest URL has one source. If a URL has two, keep one and `select` a view for every route and the policy.
- Run `curl -sI <manifest url>`: the answer is `200` with a JSON type, `Cache-Control: no-cache` and an `ETag`, and no redirect. If not, fix the host's headers or the `url`.
- If the app has a service worker, its precache list leaves the manifest out. If it does not, exclude the file.
- A custom client parses the body, throws on a failed response and answers `not-modified` for a `304`. If it catches errors or casts the JSON, rewrite it as in "Wrap your own client with `http`".
