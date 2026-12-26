import type { ParseStandardManifestOptions } from "src/types/ParseStandardManifestOptions";
import type { RouteDeclarations } from "src/types/RouteDeclarations";
import type { StandardRead } from "src/types/StandardRead";
import { assertScope } from "src/utils/assertScope";
import { SCHEMA_VERSION } from "src/utils/constants/limits";
import { fingerprint } from "src/utils/fingerprint";
import { invalidManifest } from "src/utils/invalidManifest";
import { rememberExpiry } from "src/utils/manifestExpiry";
import { measureBytes } from "src/utils/measureBytes";
import { readExpiry } from "src/utils/readExpiry";
import { readField } from "src/utils/readField";
import { readRecord } from "src/utils/readRecord";
import { readRevision } from "src/utils/readRevision";
import { readRoutes } from "src/utils/readRoutes";
import { readSupport } from "src/utils/readSupport";
import { resolveLimits } from "src/utils/resolveLimits";

const BYTE_ORDER_MARK = "\uFEFF";

const parseJson = (text: string): unknown => {
  try {
    return JSON.parse(text.startsWith(BYTE_ORDER_MARK) ? text.slice(1) : text);
  } catch {
    throw invalidManifest("The manifest is not JSON.");
  }
};

/**
 * Reads the text of a standard manifest, or throws a `BeaconError` with
 * `INVALID_DOCUMENT` that names the first rule it breaks. The whole document
 * is accepted or none of it: a manifest that is too large, of an unknown
 * schema version, for another scope, without a declared route, with a
 * decision that contradicts its route, or with times that do not hold is never
 * partly read. The text is decoded as JSON, so a repeated key keeps its last
 * value, and a field the schema does not name is ignored and never reaches the
 * document.
 *
 * @example
 * ```ts
 * const { document, revision, digest, expiresAt } = parseStandardManifest({
 *   text: await response.text(),
 *   scope,
 *   routes: { web: { kind: "target" } },
 *   now: Date.now(),
 * });
 * ```
 */
export const parseStandardManifest = <TDeclarations extends RouteDeclarations>({
  text,
  scope,
  routes,
  now,
  limits,
}: ParseStandardManifestOptions<TDeclarations>): StandardRead<TDeclarations> => {
  const bounds = resolveLimits(limits);

  if (measureBytes(text) > bounds.bytes) {
    throw invalidManifest(`The manifest is larger than ${bounds.bytes} bytes.`);
  }

  const record = readRecord(parseJson(text), "The manifest");

  if (readField(record, "schemaVersion") !== SCHEMA_VERSION) {
    throw invalidManifest(
      `The manifest schema version must be ${SCHEMA_VERSION}.`,
    );
  }

  assertScope(record, scope);

  const claimed = readField(record, "decisionRevision");

  const expiry = readExpiry({ record, now, limits: bounds });

  const decisions = readRoutes(record, routes, scope);

  const document = {
    routes: decisions,
    support: readSupport(record, routes),
  };

  if (expiry.claimed !== null) {
    rememberExpiry(document, {
      expiresAt: expiry.claimed,
      lifetime: bounds.lifetime,
    });
  }

  const read = {
    document,
    // The support facts carry a revision of their own, so a policy update under the same decision is a renewal, not a conflict.
    digest: fingerprint(JSON.stringify(decisions)),
    ...expiry.read,
  };

  // A manifest that numbers nothing claims no revision, and the core then has none to judge it by.
  if (claimed === undefined) {
    return read;
  }

  return { ...read, revision: readRevision(claimed, "decisionRevision") };
};
