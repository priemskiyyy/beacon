import { runInNewContext } from "node:vm";
import { createMockJournalStorage } from "src/mock/createMockJournalStorage";
import { settle } from "src/mock/settle";
import type { ReleaseScope } from "src/types/ReleaseScope";
import { SCOPE } from "src/utils/Beacon.fixture";
import {
  ACCEPTED_RELOAD,
  answerWithBuild,
  createWebCommandBeacon,
  startWithOffer,
  takeRun,
} from "src/utils/commands.fixture";
import { createJournalKey } from "src/utils/internal/journal/createJournalKey";
import { serializeJournal } from "src/utils/internal/journal/serializeJournal";
import { buildIntent, buildStored } from "src/utils/journal.fixture";
import {
  answer,
  buildDocument,
  createPolicyBeacon,
  evaluateSupport,
} from "src/utils/policy.fixture";
import { target } from "src/utils/routes.fixture";
import { expect, test } from "vitest";

const STAGING: ReleaseScope = { ...SCOPE, environment: "staging" };

test("replacing the scope makes the next read speak for the next scope", async () => {
  const context = createWebCommandBeacon();

  context.mock.answer({
    document: { web: target("web-build-a"), policy: { minimum: "1.0.0" } },
    expiresAt: 601_000,
  });
  context.beacon.start();
  await context.beacon.route("web").check();

  expect(context.beacon.replaceScope(STAGING)).toEqual({ status: "replaced" });

  await context.beacon.route("web").check();

  expect(context.mock.contexts().map(({ scope }) => scope.environment)).toEqual(
    ["production", "staging"],
  );
});

test("LIFE-09 the running facts are not rewritten by the scope, and the build in memory stays the build", async () => {
  const context = createWebCommandBeacon({ build: "web-build-b" });

  context.beacon.start();
  await settle();
  context.beacon.replaceScope(STAGING);
  await settle();

  expect(context.beacon.running.get().web).toMatchObject({
    state: "known",
    release: { identity: { value: "web-build-b" } },
  });
});

test("what the last scope taught is forgotten, and an offer it made is stale", async () => {
  const context = createWebCommandBeacon();
  const offer = await startWithOffer(context);
  const web = context.beacon.route("web");

  context.beacon.replaceScope(STAGING);

  expect(web.state.get()).toMatchObject({
    check: { state: "idle" },
    observation: { status: "unknown", reason: "not-checked" },
    operation: { state: "idle" },
  });
  await expect(web.reload({ offer })).resolves.toEqual({
    status: "stale",
    reason: "replaced",
  });
  expect(context.runs).toHaveLength(0);
});

test("LIFE-08 an operation that is running blocks the replacement, and the old scope stays in force", async () => {
  const context = createWebCommandBeacon();
  const offer = await startWithOffer(context);
  const web = context.beacon.route("web");
  const reloading = web.reload({ offer });

  await settle();

  expect(context.beacon.replaceScope(STAGING)).toEqual({
    status: "blocked",
    route: "web",
  });

  const checking = web.check();

  await settle();
  answerWithBuild(context.mock, "web-build-a", "208");
  await checking;

  expect(context.mock.contexts().map(({ scope }) => scope.environment)).toEqual(
    ["production", "production"],
  );

  takeRun(context.runs).settleWith(ACCEPTED_RELOAD);
  await reloading;
});

test("LIFE-08 an operation that is indeterminate blocks it until the application acknowledges", async () => {
  const context = createWebCommandBeacon();
  const offer = await startWithOffer(context);
  const web = context.beacon.route("web");
  const reloading = web.reload({ offer });

  await settle();
  takeRun(context.runs).settleWith(ACCEPTED_RELOAD);
  await reloading;

  expect(web.state.get().operation).toMatchObject({ state: "indeterminate" });
  expect(context.beacon.replaceScope(STAGING)).toEqual({
    status: "blocked",
    route: "web",
  });

  web.acknowledge();

  expect(context.beacon.replaceScope(STAGING)).toEqual({ status: "replaced" });
});

test("LIFE-08 stopping the session does not free an operation for another scope", async () => {
  const context = createWebCommandBeacon();
  const offer = await startWithOffer(context);
  const reloading = context.beacon.route("web").reload({ offer });

  await settle();
  context.beacon.stop();

  expect(context.beacon.replaceScope(STAGING)).toEqual({
    status: "blocked",
    route: "web",
  });

  await reloading;
});

test("a read of the old scope that answers after the replacement is dropped", async () => {
  const context = createWebCommandBeacon();
  const web = context.beacon.route("web");

  context.beacon.start();

  const checking = web.check();

  await settle();
  context.beacon.replaceScope(STAGING);
  answerWithBuild(context.mock, "web-build-a", "208");
  await checking;

  expect(web.state.get().observation).toMatchObject({
    status: "unknown",
    reason: "not-checked",
  });
});

test("the same scope is left alone", async () => {
  const context = createWebCommandBeacon();
  const web = context.beacon.route("web");

  await startWithOffer(context);

  const held = web.state.get();

  expect(context.beacon.replaceScope({ ...SCOPE })).toEqual({
    status: "unchanged",
  });
  expect(web.state.get()).toBe(held);

  const foreign: unknown = runInNewContext(`(${JSON.stringify(SCOPE)})`);

  expect(
    Reflect.apply(context.beacon.replaceScope, undefined, [foreign]),
  ).toEqual({ status: "unchanged" });
  expect(web.state.get()).toBe(held);
});

test("a Beacon that is stopped takes the scope for its next start, and stays stopped", async () => {
  const context = createWebCommandBeacon();

  await startWithOffer(context);
  context.beacon.stop();

  expect(context.beacon.replaceScope(STAGING)).toEqual({ status: "replaced" });
  expect(context.beacon.status.get().state).toBe("stopped");

  context.beacon.start();

  const checking = context.beacon.route("web").check();

  await settle();
  answerWithBuild(context.mock, "web-build-a", "208");
  await checking;

  expect(context.mock.contexts().at(-1)?.scope.environment).toBe("staging");
});

test("an open session starts again with the next scope, one session after the other", async () => {
  const context = createWebCommandBeacon();

  context.beacon.start();

  expect(context.beacon.status.get()).toEqual({ state: "running", session: 1 });

  context.beacon.replaceScope(STAGING);

  expect(context.beacon.status.get()).toEqual({ state: "running", session: 2 });
});

test("LIFE-02 the stop that start answered ends the session a scope replacement restarted for it", () => {
  const context = createWebCommandBeacon();
  const stop = context.beacon.start();

  context.beacon.replaceScope(STAGING);

  expect(context.beacon.status.get()).toEqual({ state: "running", session: 2 });

  stop();

  expect(context.beacon.status.get()).toEqual({ state: "stopped" });
});

test("LIFE-02 a replacement hands the restarted session to the stop of its start, and to no other", () => {
  const context = createWebCommandBeacon();
  const older = context.beacon.start();

  older();

  const current = context.beacon.start();

  context.beacon.replaceScope(STAGING);
  older();

  expect(context.beacon.status.get()).toEqual({ state: "running", session: 3 });

  current();

  expect(context.beacon.status.get()).toEqual({ state: "stopped" });
});

test("LIFE-02 starting again after a replacement answers the stop of the start that stands", () => {
  const context = createWebCommandBeacon();
  const stop = context.beacon.start();

  context.beacon.replaceScope(STAGING);

  expect(context.beacon.start()).toBe(stop);
});

test("a disposed Beacon refuses a scope", () => {
  const context = createWebCommandBeacon();

  context.beacon.dispose();

  expect(() => context.beacon.replaceScope(STAGING)).toThrow(
    expect.objectContaining({ code: "DISPOSED" }),
  );
});

test("the support evaluated for the last scope is forgotten with it", async () => {
  const context = createPolicyBeacon();

  context.beacon.start();

  const checking = context.beacon.check();

  await settle();
  answer(context.mock, buildDocument(), 601_000);
  await checking;

  expect(context.beacon.support.get().status).toBe("unsupported");

  context.beacon.replaceScope(STAGING);

  expect(context.beacon.support.get()).toMatchObject({
    status: "unknown",
    reason: "not-checked",
    evaluation: null,
  });
});

test("the revision of the support state keeps growing when a scope forgets what it evaluated", async () => {
  const context = createPolicyBeacon();
  const revisions: number[] = [];

  context.beacon.support.subscribe(() => {
    revisions.push(context.beacon.support.get().revision);
  });
  context.beacon.start();

  const checking = context.beacon.check();

  await settle();
  answer(context.mock, buildDocument(), 601_000);
  await checking;
  context.beacon.replaceScope(STAGING);

  expect(revisions).toEqual([1, 2]);
});

test("the journal reads the record of the next scope, and shows nothing of the last", async () => {
  const memory = createMockJournalStorage();

  const context = createWebCommandBeacon({
    journal: { mode: "best-effort", storage: memory },
  });

  const offer = await startWithOffer(context);
  const web = context.beacon.route("web");
  const reloading = web.reload({ offer });

  await settle();
  takeRun(context.runs).settleWith(ACCEPTED_RELOAD);
  await reloading;
  web.acknowledge();

  expect(context.beacon.transitions.get().latest).not.toBeNull();

  context.beacon.replaceScope(STAGING);
  await settle();

  expect(context.beacon.transitions.get().latest).toBeNull();
  expect(memory.records.has(createJournalKey(SCOPE))).toBe(true);
  expect(memory.records.has(createJournalKey(STAGING))).toBe(false);
});

test("the journal reads the record of the next scope, whatever the last one held", async () => {
  const memory = createMockJournalStorage();

  const context = createWebCommandBeacon({
    journal: { mode: "best-effort", storage: memory },
  });

  context.beacon.start();
  await settle();

  memory.records.set(
    createJournalKey(STAGING),
    serializeJournal([buildStored(buildIntent({ boot: { id: "boot-0" } }))]),
  );

  context.beacon.replaceScope(STAGING);
  await settle();

  expect(context.beacon.transitions.get().latest).toMatchObject({
    intent: { boot: { id: "boot-0" } },
  });
});

test("a listener that starts the Beacon while the scope is replaced leaves the journal reading the record of the next scope", async () => {
  const memory = createMockJournalStorage();

  const context = createWebCommandBeacon({
    journal: { mode: "required", storage: memory },
  });

  context.beacon.start();
  await settle();

  memory.records.set(
    createJournalKey(STAGING),
    serializeJournal([buildStored(buildIntent({ boot: { id: "boot-0" } }))]),
  );

  // The status is announced as stopped before the replacement is done, and the listener starts the session again.
  context.beacon.status.subscribe(() => {
    if (context.beacon.status.get().state !== "stopped") {
      return;
    }

    context.beacon.start();
  });
  context.beacon.replaceScope(STAGING);
  await settle();

  expect(context.beacon.transitions.get()).toMatchObject({
    journal: "ready",
    latest: { intent: { boot: { id: "boot-0" } } },
  });
});

test("the intents of the last scope are not shown for the next when its record cannot be read", async () => {
  const memory = createMockJournalStorage();

  const context = createWebCommandBeacon({
    journal: { mode: "best-effort", storage: memory },
  });

  const offer = await startWithOffer(context);
  const web = context.beacon.route("web");
  const reloading = web.reload({ offer });

  await settle();
  takeRun(context.runs).settleWith(ACCEPTED_RELOAD);
  await reloading;
  web.acknowledge();

  memory.failReads(new Error("storage offline"));
  context.beacon.replaceScope(STAGING);
  await settle();

  expect(context.beacon.transitions.get()).toMatchObject({
    journal: "degraded",
    latest: null,
  });
});

test("the last valid support of a scope is not kept beside a failure of the next", async () => {
  const policy = { failing: false };

  const context = createPolicyBeacon({
    evaluate: (support, running) => {
      if (policy.failing) {
        throw new Error("The policy of the next scope cannot be evaluated.");
      }

      return evaluateSupport(support, running);
    },
  });

  context.beacon.start();

  const checking = context.beacon.check();

  await settle();
  answer(context.mock, buildDocument(), 601_000);
  await checking;

  expect(context.beacon.support.get().evaluation).not.toBeNull();

  context.beacon.replaceScope(STAGING);
  policy.failing = true;

  const rechecking = context.beacon.check();

  await settle();
  answer(context.mock, buildDocument(), 601_000);
  await rechecking;

  expect(context.beacon.support.get()).toMatchObject({
    evaluation: null,
    error: { code: "POLICY_FAILED" },
  });
});

test("support that was never evaluated is not told that it forgot", () => {
  const context = createPolicyBeacon();
  const held = context.beacon.support.get();
  const heard: number[] = [];

  context.beacon.support.subscribe(() => {
    heard.push(context.beacon.support.get().revision);
  });
  context.beacon.replaceScope(STAGING);

  expect(heard).toEqual([]);
  expect(context.beacon.support.get()).toBe(held);
});

test("a route that learned nothing is not told that it forgot it", () => {
  const context = createWebCommandBeacon();
  const web = context.beacon.route("web");
  const held = web.state.get();
  const heard: number[] = [];

  web.state.subscribe(() => {
    heard.push(web.state.get().revision);
  });

  context.beacon.replaceScope(STAGING);

  expect(heard).toEqual([]);
  expect(web.state.get()).toBe(held);
});

test("a listener that replaces the scope as it hears that one route could not select leaves no offer of the last scope on another", async () => {
  const context = createPolicyBeacon();
  const { beacon } = context;

  beacon.diagnostics.events.subscribe(({ type }) => {
    if (type !== "route-failed") {
      return;
    }

    beacon.replaceScope(STAGING);
  });
  beacon.start();
  await settle();

  const checked = beacon.check();

  await settle();
  answer(context.mock, {
    ...buildDocument(),
    get web(): never {
      throw new Error("This part of the manifest cannot be read.");
    },
  });
  await checked;

  expect(beacon.route("web").state.get()).toMatchObject({
    check: { state: "idle" },
    observation: { status: "unknown", reason: "not-checked" },
  });
  expect(beacon.route("binary").state.get().observation).toMatchObject({
    status: "unknown",
    reason: "not-checked",
  });
  expect(beacon.support.get()).toMatchObject({
    status: "unknown",
    reason: "not-checked",
  });
});

test("a listener that replaces the scope as it hears that the policy failed leaves no failure of the last scope in the next", async () => {
  const context = createPolicyBeacon({
    evaluate: () => {
      throw new Error("This policy cannot be read.");
    },
  });

  const { beacon } = context;

  beacon.diagnostics.events.subscribe(({ type }) => {
    if (type !== "policy-failed") {
      return;
    }

    beacon.replaceScope(STAGING);
  });
  beacon.start();
  await settle();

  const checked = beacon.check();

  await settle();
  answer(context.mock, buildDocument());
  await checked;

  expect(beacon.support.get()).toMatchObject({
    status: "unknown",
    reason: "not-checked",
    error: null,
  });
  expect(beacon.route("binary").state.get().observation).toMatchObject({
    status: "unknown",
    reason: "not-checked",
  });
});

test("whoever hears that a route could not select reads what the same answer brought to the others", async () => {
  const context = createPolicyBeacon();
  const { beacon } = context;
  const heard: string[] = [];

  beacon.diagnostics.events.subscribe(({ type }) => {
    if (type !== "route-failed") {
      return;
    }

    heard.push(beacon.route("binary").state.get().observation.status);
  });
  beacon.start();
  await settle();

  const checked = beacon.check();

  await settle();
  answer(context.mock, {
    ...buildDocument(),
    get web(): never {
      throw new Error("This part of the manifest cannot be read.");
    },
  });
  await checked;

  expect(heard).toEqual(["available"]);
});
