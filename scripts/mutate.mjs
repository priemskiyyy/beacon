// Mutation checks: each mutant weakens one rule the tests must defend. A
// survivor is either a missing test or dead code. No file of the workspace
// changes, and a red baseline stops the run.
//
//   node scripts/mutate.mjs                        every mutant
//   node scripts/mutate.mjs --project expo         only the mutants of that vitest project
//   node scripts/mutate.mjs --project core --project expo
//
// `--project <name>` may be repeated. Only the baselines and the mutants of the
// named projects run, and a name no mutant belongs to is refused. The check
// that each `find` occurs exactly once in its file still covers every mutant.
import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { availableParallelism, tmpdir } from "node:os";
import path from "node:path";
import { performance } from "node:perf_hooks";
import { clearTimeout, setTimeout } from "node:timers";
import { mutants } from "./mutants.mjs";
import { selectMutationShard } from "./mutationShard.mjs";
import { workspace } from "./packWorkspace.mjs";

// How long all tests of a project may take before any mistake is planted, also on a slow machine.
const BASELINE_PATIENCE = 300_000;

// Tests that hang on a mistake have noticed it. On a slow machine a run is slow without hanging, so the first run of its project says what is too long.
const getPatience = (took) => Math.max(60_000, took * 3);

// The suites of the core register tests from inside of a test, which one shared page refuses, and the queries of the inspector are slower when all files share a page.
const ISOLATED = ["core", "core-hermes", "devtools"];

const readProjects = (args) => {
  const names = [];

  for (let index = 0; index < args.length; index += 2) {
    const name = args[index + 1];

    if (args[index] !== "--project" || name === undefined) {
      throw new Error(
        `Unknown argument ${args[index]}. Usage: node scripts/mutate.mjs [--project <name>]...`,
      );
    }

    names.push(name);
  }

  return names;
};

const known = new Set(mutants.map(({ project }) => project));
const chosen = readProjects(process.argv.slice(2));

for (const name of chosen) {
  if (!known.has(name)) {
    throw new Error(
      `No mutant runs in the project ${name}. Projects with mutants: ${[...known].join(", ")}.`,
    );
  }
}

// Every mutant is held to this, the ones a filter leaves out too, so that a file that moved is found by whoever runs any of them.
for (const { file, find } of mutants) {
  const source = readFileSync(path.join(workspace, file), "utf8");

  for (const place of [find].flat()) {
    if (source.split(place).length !== 2) {
      throw new Error(`${file} must contain exactly once: ${place}`);
    }
  }
}

const selected = selectMutationShard(
  [...mutants.entries()].filter(
    ([, { project }]) => chosen.length === 0 || chosen.includes(project),
  ),
  process.env.MUTATION_SHARD,
);

// Vitest writes its report into one file for all runs unless it is told otherwise.
const reports = mkdtempSync(path.join(tmpdir(), "beacon-mutants-"));

const running = new Set();

// Each run is a process group of its own, so one that hangs would outlive this script.
process.on("exit", () => {
  for (const pid of running) {
    process.kill(-pid, "SIGKILL");
  }

  rmSync(reports, { recursive: true, force: true });
});

for (const signal of ["SIGINT", "SIGTERM"]) {
  process.on(signal, () => process.exit(1));
}

// Vitest says it so for a test and for a hook.
const OUT_OF_TIME = /(?:Test|Hook) timed out in \d+ms/;

const readFailures = (report) => {
  try {
    return JSON.parse(readFileSync(report, "utf8")).testResults.flatMap(
      ({ assertionResults }) =>
        assertionResults.flatMap(({ status, fullName, failureMessages }) => {
          if (status !== "failed") {
            return [];
          }

          const [message = ""] = failureMessages;

          return [
            {
              fullName,
              firstLine: message.split("\n")[0],
              isOutOfTime: failureMessages.every((text) =>
                OUT_OF_TIME.test(text),
              ),
            },
          ];
        }),
    );
  } catch {
    return null;
  }
};

let started = 0;

const run = ({ project, mutant, patience, only = [] }) =>
  new Promise((resolve) => {
    started += 1;

    const report = path.join(reports, `${started}.json`);

    const child = spawn(
      "node_modules/.bin/vitest",
      [
        "run",
        ...only,
        "--config",
        "scripts/mutate.config.mjs",
        "--project",
        project,
        "--reporter",
        "json",
        "--outputFile",
        report,
        // What a random story notices today, it can miss tomorrow. A mistake counts only when a fixed test sees it.
        "--exclude",
        "**/*.property.test.ts",
        "--exclude",
        "**/*.model.test.ts",
        // The laws take ten times as long as the rest, and the fixed test of a rule says more.
        "--exclude",
        "**/laws/**",
        "--passWithNoTests",
        // One red test has noticed it.
        "--bail",
        "1",
        "--testTimeout",
        "30000",
        "--maxWorkers",
        "1",
        ...(ISOLATED.includes(project) ? [] : ["--no-isolate"]),
      ],
      {
        cwd: workspace,
        env: { ...process.env, BEACON_MUTANT: mutant },
        stdio: "ignore",
        detached: true,
      },
    );

    running.add(child.pid);

    const begun = performance.now();
    let hangs = false;

    const timer = setTimeout(() => {
      hangs = true;
      process.kill(-child.pid, "SIGKILL");
    }, patience);

    child.on("close", (code) => {
      clearTimeout(timer);
      running.delete(child.pid);
      resolve({
        code,
        hangs,
        took: performance.now() - begun,
        failed: readFailures(report),
      });
    });
  });

// All at once they starve each other, and a test with a short limit turns red without any mistake.
const runAll = async (items, task) => {
  const queue = [...items.entries()];
  const answers = [];

  const drain = async () => {
    for (let next = queue.shift(); next; next = queue.shift()) {
      const [index, item] = next;

      answers[index] = await task(item);
    }
  };

  await Promise.all(Array.from({ length: availableParallelism() }, drain));

  return answers;
};

const projects = [...new Set(selected.map(([, { project }]) => project))];

const baselines = await runAll(projects, (project) =>
  run({ project, mutant: undefined, patience: BASELINE_PATIENCE }),
);

const describeProblem = ({ code, hangs, failed }) => {
  if (hangs) {
    return `too slow, not done after ${BASELINE_PATIENCE / 1000} seconds`;
  }

  if (failed === null) {
    return `no report, Vitest ended with ${code}`;
  }

  if (failed.length > 0) {
    return failed
      .map(({ fullName, firstLine }) => `red: ${fullName}\n    ${firstLine}`)
      .join("\n  ");
  }

  if (code === 0) {
    return null;
  }

  return `Vitest ended with ${code}, and no test is red`;
};

const problems = projects.flatMap((project, index) => {
  const problem = describeProblem(baselines[index]);

  if (problem === null) {
    return [];
  }

  return [`${project}: ${problem}`];
});

if (problems.length > 0) {
  console.error(
    `Before any mistake is planted:\n  ${problems.join("\n  ")}\nA mutation run against them proves nothing. The adapters and the bindings read the built core, so run \`pnpm build\` first.`,
  );
  process.exit(1);
}

const patiences = new Map(
  projects.map((project, index) => [
    project,
    getPatience(baselines[index].took),
  ]),
);

console.log(`Baselines green. Planting ${selected.length} mistakes.\n`);

// "SLOW" says nothing yet: the mistake may have made a test wait for ever, or the machine was busy.
const judge = ({ hangs, failed }) => {
  if (hangs) {
    return "SLOW";
  }

  // A run also fails when the mistake does not compile, and then no test has noticed it.
  if (failed === null || failed.length === 0) {
    return "SURVIVED";
  }

  return failed.every(({ isOutOfTime }) => isOutOfTime) ? "SLOW" : "KILLED";
};

// The tests beside the file notice most mistakes, in a fraction of the time that all tests of the project take.
const plant = async ([index, { file, project }]) => {
  const options = {
    project,
    mutant: `${index}`,
    patience: patiences.get(project),
  };

  const beside = judge(
    await run({ ...options, only: [file.replace(/\.\w+$/, ".")] }),
  );

  if (beside === "KILLED") {
    return beside;
  }

  return judge(await run(options));
};

const survivors = [];
const slow = [];

await runAll(selected, async (mutant) => {
  const [, { describes }] = mutant;
  const answer = await plant(mutant);

  if (answer === "SLOW") {
    slow.push(mutant);

    return;
  }

  if (answer === "SURVIVED") {
    survivors.push(describes);
  }

  console.log(`${answer.padEnd(8)} ${describes}`);
});

// Alone on the machine, what is still too slow does not end because of the mistake.
for (const mutant of slow) {
  const [, { describes }] = mutant;
  const answer = await plant(mutant);

  if (answer === "SURVIVED") {
    survivors.push(describes);
    console.log(`SURVIVED ${describes}`);

    continue;
  }

  console.log(
    answer === "SLOW"
      ? `KILLED   ${describes} (a test never ends, also alone)`
      : `KILLED   ${describes} (alone, after it was too slow beside others)`,
  );
}

console.log(
  `\nKilled ${selected.length - survivors.length} of ${selected.length} mutants.`,
);

if (survivors.length > 0) {
  console.error(
    `\nSurvivors, each a missing test or dead code:\n  ${survivors.join("\n  ")}`,
  );
  process.exit(1);
}
