import type { createApp } from "src/laws/createApp.fixture";

/** One application of the laws, with all that it saw. */
export type App = ReturnType<typeof createApp>;
