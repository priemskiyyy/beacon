/**
 * What `foreground` listens to: a Pulse satisfies it. Its state says where the
 * app is, and a `foreground` event says how long the app was away, in
 * milliseconds, or `null` where that was not observed.
 *
 * @example
 * ```ts
 * declare const pulse: ForegroundSourceLike;
 *
 * const returns = foreground({ source: pulse, minAway: 30_000 });
 * ```
 */
export type ForegroundSourceLike = {
  state: {
    get(): { phase: "foreground" | "background" | "unknown" };
    subscribe(listener: () => void): () => void;
  };
  on(
    type: "foreground",
    listener: (event: { observedAway: number | null }) => void,
  ): () => void;
};
