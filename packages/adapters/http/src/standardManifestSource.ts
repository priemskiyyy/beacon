import { BeaconError } from "@priemskiyyy/beacon";
import type { ReleaseSource } from "@priemskiyyy/beacon";
import { http } from "src/http";
import { readStandardManifest } from "src/readStandardManifest";
import type { ManifestFetch } from "src/types/ManifestFetch";
import type { RouteDeclarations } from "src/types/RouteDeclarations";
import type { StandardManifest } from "src/types/StandardManifest";
import type { StandardManifestSourceOptions } from "src/types/StandardManifestSourceOptions";

// A host without `fetch`, such as a test run or an old server, says what to pass instead of failing on a missing name.
const readGlobalFetch = (): ManifestFetch => {
  if (typeof fetch === "undefined") {
    throw new BeaconError({
      code: "SOURCE_FAILED",
      message:
        "There is no global fetch here: pass one as the fetch option of standardManifestSource.",
    });
  }

  return fetch;
};

/**
 * A manifest served at a URL as a release source: the request, the validator,
 * the scope and the time are this source's, and what is read is a standard
 * manifest for the routes you declare. It asks the global `fetch` for `url`
 * with `cache: "no-cache"`, so a browser revalidates with the server instead
 * of serving its stored copy, sends the `ETag` of the answer it holds back as
 * `If-None-Match`, reads the time from the Beacon's clock, and refuses
 * everything that is not a valid manifest for the scope, a redirect included.
 * A manifest a static host serves needs only `schemaVersion` and `routes`:
 * without an `expiresAt` of its own its evidence holds for the client's
 * window, and every read that the server confirms starts the window again.
 * `fetch` is the door for your own client, and `http` for a manifest that is
 * not the standard one.
 *
 * @example
 * ```ts
 * const manifest = standardManifestSource({
 *   url: "/releases.json",
 *   routes: { web: { kind: "target" } },
 * });
 * const web = manifest.select((document) => document.routes.web);
 * ```
 */
export const standardManifestSource = <TDeclarations extends RouteDeclarations>(
  options: StandardManifestSourceOptions<TDeclarations>,
): ReleaseSource<StandardManifest<TDeclarations>> => {
  const { url, routes, headers = {}, name = "manifest", limits } = options;

  // Whether the server lets a page send the validator back. On another origin the header needs a permission of its own (`Access-Control-Allow-Headers`), and a browser that finds none fails the request and says no more than for a network that is gone. It is unclear while neither kind of request got through, and then each read asks once, without it.
  let condition: "untried" | "allowed" | "unclear" | "refused" = "untried";

  // A connection that just came back can fail one request and carry the next, which looks like a refusal, so the header has a second try.
  let refusals = 0;

  return http({
    name,
    fetch: async (context) => {
      const { scope, signal, clock, validator } = context;
      // Called as a plain function: a browser's `fetch` refuses any other `this`.
      const send = options.fetch ?? readGlobalFetch();

      const ask = (sent: Record<string, string>) =>
        send(url, { signal, cache: "no-cache", headers: sent });

      const askWhole = async () => {
        const whole = await ask(headers);

        if (condition === "unclear") {
          condition = "untried";
        }

        return whole;
      };

      const askConditionally = async (etag: string) => {
        try {
          const confirmed = await ask({ ...headers, "if-none-match": etag });

          condition = "allowed";

          return confirmed;
        } catch (error) {
          const isRefusal =
            condition === "untried" && error instanceof TypeError;

          if (!isRefusal || signal.aborted) {
            throw error;
          }

          // Asked once more without it: only a server that answers this one can have refused the header.
          condition = "unclear";

          const whole = await ask(headers);

          refusals += 1;
          condition = refusals > 1 ? "refused" : "untried";

          return whole;
        }
      };

      const isWhole = condition === "refused" || condition === "unclear";

      const response =
        validator === null || isWhole
          ? await askWhole()
          : await askConditionally(validator);

      return readStandardManifest({
        response,
        scope,
        routes,
        now: clock.now(),
        ...(limits === undefined ? {} : { limits }),
      });
    },
  });
};
