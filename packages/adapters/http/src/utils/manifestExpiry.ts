type Claim = {
  /** When the authority said the manifest stops holding. */
  expiresAt: number;
  lifetime: number;
};

const claims = new WeakMap<object, Claim>();

/**
 * Remembers what the authority of a manifest said about its end, by the
 * document it became. The evidence of one read is cut to the lifetime limit,
 * and what is cut off is needed again when the backend confirms the document.
 */
export const rememberExpiry = (document: object, claim: Claim) => {
  claims.set(document, claim);
};

/** How long a document holds that its backend confirms now, by the rule it was read with: the narrowest of what its authority said and the lifetime from now. `undefined` when no manifest reader made it, or its authority said nothing. */
export const renewExpiry = (document: unknown, now: number) => {
  if (typeof document !== "object" || document === null) {
    return undefined;
  }

  const claim = claims.get(document);

  if (claim === undefined) {
    return undefined;
  }

  return Math.min(claim.expiresAt, now + claim.lifetime);
};
