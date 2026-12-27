import { availableParallelism } from "node:os";

// One compiler for each page, all at once, takes more memory than a laptop or a CI machine has.
export const runInTurns = async (items, work) => {
  const queue = [...items].entries();
  const results = [];

  const drain = async () => {
    for (const [index, item] of queue) {
      results[index] = await work(item);
    }
  };

  await Promise.all(Array.from({ length: availableParallelism() }, drain));

  return results;
};
