# Abort a command

A `signal` on a command call ends your wait for it, never the update provider's work.

## Abort a wait

Use this to stop waiting for a command, for example after a timeout.

```ts
import { beacon } from "src/beacon";

export const reloadWithin = (milliseconds: number) => {
  const web = beacon.route("web");
  const { observation } = web.state.get();

  if (observation.status !== "available") {
    return null;
  }

  return web.reload({
    offer: observation.offer,
    signal: AbortSignal.timeout(milliseconds),
  });
};
```

| Abort arrives   | Outcome                                                                                                                                         |
| --------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| before dispatch | `cancelled`, at stage before-dispatch, settling or journaling. The update provider is never asked, and a reservation already taken is released. |
| after dispatch  | `indeterminate` with reason `aborted-after-dispatch`                                                                                            |

- An abort ends a wait. It never proves the update provider stopped.
