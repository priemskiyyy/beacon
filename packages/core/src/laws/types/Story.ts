import type { Act } from "src/laws/types/Act";

/** What happens, one after the other, and the one thing that happens inside of the callback with that number. */
export type Story = {
  acts: Act[];
  inside: { at: number; act: Act } | null;
};
