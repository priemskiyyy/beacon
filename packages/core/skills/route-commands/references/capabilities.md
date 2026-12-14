# What a command declares

Each command of a route declares a reference, impacts and a binding in `route.capabilities`.

## Read it before offering the command

Use this to warn the user before a command replaces the page or hands them off.

```ts
import { beacon } from "src/beacon";

const { impacts, binding, reference } = beacon.route("web").capabilities.reload;

export const warnsAboutReload =
  impacts.includes("document-replacement") && reference === "offer";

console.info(binding);
```

| Impact                       | Means                                                                     |
| ---------------------------- | ------------------------------------------------------------------------- |
| `document-replacement`       | the current document is replaced by a navigation                          |
| `javascript-restart`         | the JavaScript runtime restarts                                           |
| `native-update-flow`         | the update provider's own update UI or install takes over                 |
| `worker-takeover`            | a service worker starts controlling clients                               |
| `external-handoff`           | the user leaves for a store or another application                        |
| `may-activate-on-next-start` | preparing may make the update provider select the result on a later start |

A binding says how tightly the command follows what the user saw:

| Binding               | Means                                                                                  |
| --------------------- | -------------------------------------------------------------------------------------- |
| `unpinned-navigation` | the browser loads whatever is deployed                                                 |
| `provider-current`    | the update provider acts on its own current selection, which may differ from the offer |
| `exact-instance`      | the command is bound to one observed instance                                          |
| `store-destination`   | the command opens a store page, not a binary                                           |
