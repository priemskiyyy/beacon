import path from "node:path";
import { mergeConfig } from "vitest/config";

import base from "../vitest.config.ts";
import { mutants } from "./mutants.mjs";
import { workspace } from "./packWorkspace.mjs";

const { BEACON_MUTANT } = process.env;
const mutant = BEACON_MUTANT === undefined ? undefined : mutants[BEACON_MUTANT];

// A mistake may change several places at once, such as an import and its use.
const plant = (code, { find, replace }) => {
  const replaces = [replace].flat();

  return [find]
    .flat()
    .reduce(
      (source, place, index) =>
        source.replace(place, () => replaces[index] ?? ""),
      code,
    );
};

// The mistake exists only in what Vitest loads, so no source changes, not even when a run is stopped, and many can go on at once.
export default mergeConfig(base, {
  root: workspace,
  // The cache does not know about the mistake, and would give out the right code.
  test: { fsModuleCache: false },
  plugins: [
    {
      name: "beacon-mutant",
      enforce: "pre",
      transform(code, id) {
        if (mutant === undefined) {
          return null;
        }

        const [file] = id.split("?");

        if (file !== path.join(workspace, mutant.file)) {
          return null;
        }

        return { code: plant(code, mutant), map: null };
      },
    },
  ],
});
