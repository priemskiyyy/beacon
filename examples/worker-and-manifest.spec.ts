import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import type { RequestListener, Server } from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";
import { rolldown } from "rolldown";

// Two built adapters against what only a browser has: a real service worker that takes over from another, and a manifest on another origin, whose server decides which headers a page may send. A page out of the back-forward cache and a second tab are not made here.
const ROOT = fileURLToPath(new URL("..", import.meta.url));
const CORE = path.join(ROOT, "packages/core/dist/index.js");

const lab = { code: "", folder: "" };

test.beforeAll(async () => {
  lab.folder = mkdtempSync(path.join(tmpdir(), "beacon-worker-"));

  const entry = path.join(lab.folder, "entry.mjs");

  const adapter = (name: string) =>
    JSON.stringify(path.join(ROOT, `packages/adapters/${name}/dist/index.js`));

  writeFileSync(
    entry,
    `export { Beacon } from ${JSON.stringify(CORE)};\nexport { serviceWorker } from ${adapter("service-worker")};\nexport { standardManifestSource } from ${adapter("http")};\n`,
  );

  const bundle = await rolldown({ input: entry, logLevel: "silent" });
  const { output } = await bundle.generate({ format: "iife", name: "Lab" });

  await bundle.close();

  lab.code = output
    .flatMap((item) => {
      if (item.type !== "chunk") {
        return [];
      }

      return [item.code];
    })
    .join("\n");
});

test.afterAll(() => {
  rmSync(lab.folder, { recursive: true, force: true });
});

const servers: Server[] = [];

const listen = (listener: RequestListener) =>
  new Promise<string>((resolve) => {
    const server = createServer(listener);

    servers.push(server);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();

      if (address === null || typeof address === "string") {
        throw new Error("The server has no port.");
      }

      resolve(`http://127.0.0.1:${address.port}`);
    });
  });

test.afterEach(() => {
  for (const server of servers.splice(0)) {
    server.closeAllConnections();
    server.close();
  }
});

const WORKER = `
addEventListener("message", (event) => { if (event.data.type === "SKIP_WAITING") { skipWaiting(); } });
addEventListener("activate", (event) => { event.waitUntil(clients.claim()); });
`;

const SCOPE =
  '{ application: "com.example.notes", environment: "production", platform: "web", distribution: "public-web" }';

// A page of its own, with the worker of the version that the spec deploys.
const openPage = async (page: Page) => {
  const deployed = { version: 1 };

  const url = await listen((request, response) => {
    if (request.url === "/sw.js") {
      response.setHeader("content-type", "text/javascript");
      response.setHeader("cache-control", "no-store");
      response.end(`// version ${deployed.version}\n${WORKER}`);

      return;
    }

    response.setHeader("content-type", "text/html");
    response.end("<!doctype html><title>Notes</title>");
  });

  await page.goto(url);
  await page.addScriptTag({ content: lab.code });

  return deployed;
};

const readPrepared = (page: Page) =>
  page.evaluate("beacon.route('worker').state.get().prepared.status");

const readObservation = (page: Page) =>
  page.evaluate("beacon.route('worker').state.get().observation.status");

test("a real worker that waits is offered, takes over when it is asked, and leaves a reload that a sign-in does not take away", async ({
  page,
}) => {
  const deployed = await openPage(page);

  await page.evaluate(`(async () => {
    await navigator.serviceWorker.register("/sw.js");
    await navigator.serviceWorker.ready;
    window.beacon = new Lab.Beacon({ scope: ${SCOPE}, routes: { worker: Lab.serviceWorker() } });
    beacon.start();
    await beacon.check();
  })()`);

  expect(await readObservation(page)).toBe("none");

  deployed.version = 2;
  await page.evaluate("beacon.check().then(() => {})");
  await expect.poll(() => readObservation(page)).toBe("available");

  expect(await readPrepared(page)).toBe("none");

  const activation = await page.evaluate(
    "beacon.route('worker').activate({ offer: beacon.route('worker').state.get().observation.offer }).then(({ status }) => status)",
  );

  expect(activation).toBe("accepted");
  await expect.poll(() => readPrepared(page)).toBe("ready");

  await page.evaluate(
    `beacon.replaceScope({ ...${SCOPE}, partition: "account-2" }).status`,
  );
  await page.evaluate("beacon.check().then(() => {})");
  await expect.poll(() => readPrepared(page)).toBe("ready");

  const loaded = page.waitForEvent("load");

  await page.evaluate(
    "void beacon.route('worker').reload({ prepared: beacon.route('worker').state.get().prepared.value })",
  );
  await loaded;

  // The new document runs under the new worker, so there is nothing left to reload into.
  await page.addScriptTag({ content: lab.code });
  await page.evaluate(`(async () => {
    window.beacon = new Lab.Beacon({ scope: ${SCOPE}, routes: { worker: Lab.serviceWorker() } });
    beacon.start();
    await beacon.check();
  })()`);

  expect(await readPrepared(page)).toBe("none");
  expect(await readObservation(page)).toBe("none");
});

for (const { allowed, asked } of [
  { allowed: "", asked: { least: 2, most: 2 } },
  { allowed: "If-None-Match", asked: { least: 1, most: 3 } },
]) {
  test(`a manifest on another origin is read again and again, allowing "${allowed}"`, async ({
    page,
  }) => {
    // A browser asks for the permission before it sends the header, and never without the header.
    const questions: string[] = [];

    const manifest = await listen((request, response) => {
      response.setHeader("access-control-allow-origin", "*");
      response.setHeader("access-control-expose-headers", "ETag");
      response.setHeader("access-control-allow-headers", allowed);

      if (request.method !== "GET") {
        questions.push(request.method ?? "");
        response.end();

        return;
      }

      response.setHeader("etag", '"b"');
      response.setHeader("cache-control", "no-cache");

      if (request.headers["if-none-match"] === '"b"') {
        response.statusCode = 304;
        response.end();

        return;
      }

      response.setHeader("content-type", "application/json");
      response.end(
        '{"schemaVersion":1,"routes":{"web":{"kind":"none","reason":"up-to-date"}}}',
      );
    });

    await openPage(page);

    const answers = await page.evaluate(`(async () => {
      const source = Lab.standardManifestSource({ url: ${JSON.stringify(`${manifest}/releases.json`)}, routes: { web: { kind: "target" } } });
      const scope = ${SCOPE};
      const answers = [];

      for (let attempt = 1; attempt <= 4; attempt += 1) {
        const read = await source.read({ scope, attempt, signal: new AbortController().signal, clock: { now: () => Date.now() } });

        answers.push(read.document.routes.web.reason);
      }

      return answers;
    })()`);

    expect(answers).toEqual([
      "up-to-date",
      "up-to-date",
      "up-to-date",
      "up-to-date",
    ]);
    // A server that refuses is asked twice and then no more. One that allows is asked as often as the browser likes, and the header arrives.
    expect(questions.length).toBeGreaterThanOrEqual(asked.least);
    expect(questions.length).toBeLessThanOrEqual(asked.most);
  });
}
