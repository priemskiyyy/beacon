import { createApp } from "src/laws/createApp.fixture";
import { findBroken } from "src/laws/findBroken.fixture";
import { flush } from "src/laws/flush.fixture";
import type { Act } from "src/laws/types/Act";
import type { Story } from "src/laws/types/Story";

const END: Act = "dispose";

/** Plays one story and asks after each act. It always ends with the end, after which nothing may be left. */
export const playStory = async ({ acts, inside }: Story) => {
  const app = createApp(inside);

  for (const act of [...acts, END]) {
    app.perform(act);
    app.runDue();
    await flush();
    // A callback that comes after the act can take its time too.
    app.runDue();
    await flush();

    const broken = findBroken(app);

    if (broken === null) {
      continue;
    }

    return {
      broken: `${broken}, after "${act}"`,
      callbacks: app.callbacks(),
    };
  }

  return { broken: null, callbacks: app.callbacks() };
};
