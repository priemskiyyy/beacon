const TURNS = 40;

/** Lets everything that waits for a promise go on, without a timer of the host. */
export const flush = async () => {
  for (let turn = 0; turn < TURNS; turn += 1) {
    await Promise.resolve();
  }
};
