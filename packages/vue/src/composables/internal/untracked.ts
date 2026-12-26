import { ReactiveEffect } from "vue";

/** What the function answers, read apart from the effect that is running: Beacon calls a selector in the middle of whatever effect of the application made it report, and what the selector reads is no business of that one. */
export const untracked = <TValue>(read: () => TValue): TValue => {
  // Vue exports no way to pause tracking, and an effect of its own takes what is read while it runs.
  const reading = new ReactiveEffect(read);

  try {
    return reading.run();
  } finally {
    reading.stop();
  }
};
