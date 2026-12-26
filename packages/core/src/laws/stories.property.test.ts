import fc from "fast-check";
import { ACTS } from "src/laws/listActs.fixture";
import { playStory } from "src/laws/playStory.fixture";
import { expect, test } from "vitest";

// Long stories of the same application, for what no short order reaches. A failure prints its seed and its shortest story; the seed is never fixed.
const RUNS = Number.parseInt(process.env["BEACON_RUNS"] ?? "150", 10);

test(
  "a long story of late answers, lost commands, accounts and a slow storage keeps every promise",
  {
    timeout: 3_000_000,
  },
  async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.array(fc.constantFrom(...ACTS.filter((act) => act !== "dispose")), {
          minLength: 5,
          maxLength: 40,
        }),
        fc.option(
          fc.record({ at: fc.nat(150), act: fc.constantFrom(...ACTS) }),
          { nil: null },
        ),
        async (acts, inside) => {
          const { broken } = await playStory({
            acts: ["start", "check", ...acts],
            inside,
          });

          expect(broken).toBe(null);
        },
      ),
      { numRuns: RUNS },
    );
  },
);
