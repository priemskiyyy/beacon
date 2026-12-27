import type { StoredTransition } from "src/types/internal/StoredTransition";
import type { TransitionIntent } from "src/types/TransitionIntent";
import { compareIdentities } from "src/utils/compareIdentities";

// The same attempt is the same command on the same route at the same target: a new deployment decision names another target.
const isSameAttempt = (left: TransitionIntent, right: TransitionIntent) => {
  if (left.route !== right.route || left.command !== right.command) {
    return false;
  }

  if (left.target === null || right.target === null) {
    return left.target === right.target;
  }

  return compareIdentities(left.target, right.target) === "same";
};

/**
 * How many boots in a row, before the intent's own, have left this target
 * unreached. Only an unreached target counts, and any other outcome, or
 * another target, starts the count again, so a legitimate new decision is
 * never charged for an old one. Several intents of one boot are one boot, and
 * an intent of the boot being judged is not an earlier one. A record that is
 * full forgets its oldest boots, and what its newest attempt counted still
 * holds them.
 */
export const countAttempts = (
  intent: TransitionIntent,
  history: StoredTransition[],
  { isFull = false } = {},
) => {
  const boots = new Set<string>();

  const newestFirst = [...history].reverse();

  for (const earlier of newestFirst) {
    if (earlier.intent.boot.id === intent.boot.id) {
      continue;
    }

    if (earlier.outcome !== "target-not-running") {
      break;
    }

    if (!isSameAttempt(earlier.intent, intent)) {
      break;
    }

    boots.add(earlier.intent.boot.id);
  }

  if (!isFull) {
    return boots.size;
  }

  const newest = newestFirst.find(
    (earlier) =>
      earlier.intent.boot.id !== intent.boot.id ||
      isSameAttempt(earlier.intent, intent),
  );

  if (newest === undefined || !isSameAttempt(newest.intent, intent)) {
    return boots.size;
  }

  return Math.max(boots.size, newest.attempts);
};
