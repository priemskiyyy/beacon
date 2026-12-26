import type {
  ReleaseIdentity,
  RouteBody,
  RunningRelease,
} from "@priemskiyyy/beacon";
import { createReleaseDriver } from "@priemskiyyy/beacon/adapter";
import type { CommandMap, ProviderResult } from "@priemskiyyy/beacon/adapter";
import type { Ferry } from "src/ferry";

type Native = { ferry: Ferry };

const identify = (id: string | null | undefined): ReleaseIdentity => {
  if (id === undefined || id === null || id === "") {
    return { status: "unknown", reason: "no-id" };
  }

  return { status: "known", authority: "ferry", domain: "parcel", value: id };
};

const commands = {
  load: {
    reference: "offer",
    impacts: ["may-activate-on-next-start"],
    binding: "exact-instance",
    run: async ({
      native,
      offer,
    }): Promise<ProviderResult<{ kind: "load-requested" }>> => {
      const { identity } = offer.release;

      if (identity.status === "unknown") {
        return { status: "unsupported", reason: "no-id" };
      }

      if (!(await native.ferry.load(identity.value))) {
        return { status: "unsupported", reason: "no-room" };
      }

      return { status: "accepted", receipt: { kind: "load-requested" } };
    },
  },
  dock: {
    reference: "prepared",
    impacts: ["javascript-restart"],
    binding: "provider-current",
    run: async ({
      native,
      prepared,
      signal,
    }): Promise<ProviderResult<{ kind: "dock-requested" }>> => {
      const { identity } = prepared.release;
      const aboard = await native.ferry.getAboard();

      if (identity.status === "unknown" || aboard !== identity.value) {
        return { status: "stale" };
      }

      if (signal.aborted) {
        return { status: "cancelled", stage: "session-ended" };
      }

      await native.ferry.dock();

      return { status: "accepted", receipt: { kind: "dock-requested" } };
    },
  },
} satisfies CommandMap<Native, RouteBody, RouteBody>;

export const fromFerry = ({ ferry }: { ferry: Ferry }) =>
  createReleaseDriver<Native, RouteBody, RouteBody, typeof commands>({
    name: "ferry",
    subject: "bundle",
    prepares: true,
    exclusive: ferry,
    running: (): RunningRelease => {
      const id = ferry.running();

      return { identity: identify(id), label: id, raw: { id } };
    },
    open: ({ emit }) => {
      const tellAboard = (id: string) => {
        emit.prepared({
          status: "ready",
          value: { release: { identity: identify(id) } },
        });
      };

      ferry.onAboard(tellAboard);

      return {
        native: { ferry },
        check: async () => {
          const parcel = await ferry.look();

          if (parcel === null) {
            return {
              status: "none",
              reason: "no-decision",
              detail: "up-to-date",
            };
          }

          return {
            status: "available",
            offer: { release: { identity: identify(parcel.id) } },
          };
        },
        reconcile: async () => {
          const aboard = await ferry.getAboard();

          if (aboard === null) {
            return;
          }

          tellAboard(aboard);
        },
        dispose: () => ferry.offAboard(tellAboard),
      };
    },
    commands,
  });
