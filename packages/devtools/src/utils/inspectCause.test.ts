import type { BeaconDiagnosticEvent } from "@priemskiyyy/beacon";
import { copyEvent } from "src/utils/copyEvent";
import { expect, test } from "vitest";

const event: BeaconDiagnosticEvent = {
  type: "journal-failed",
  timestamp: 1_700_000_000_000,
  session: 2,
  route: null,
  command: null,
  attempt: null,
  operation: null,
  reason: "JOURNAL_FAILED",
  cause: null,
};

test("a DOMException, as a full storage or an aborted fetch throws, is shown with its message", () => {
  const cause = new DOMException(
    "The quota has been exceeded.",
    "QuotaExceededError",
  );

  expect(copyEvent({ ...event, cause }, 1).cause).toContain(
    "The quota has been exceeded.",
  );
});

test("a revoked proxy thrown as a cause is recorded as a value that cannot be inspected", () => {
  const { proxy, revoke } = Proxy.revocable({}, {});

  revoke();

  expect(() => copyEvent({ ...event, cause: proxy }, 1)).not.toThrow();
});
