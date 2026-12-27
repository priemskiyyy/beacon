# New versions of the guide come with the ferry

The guide is an app on tablets. New versions of it come with our own service, the ferry in `src/ferry.ts`. We use `@priemskiyyy/beacon` for updates, and nothing connects the two yet. The ferry is used in other places of the app too.

## 1. `src/fromFerry.ts`

Export `fromFerry({ ferry })`, a Beacon route for the ferry with two commands: `load` brings the version that is offered, and `dock` starts the app with the one that is there. A command needs nothing from the caller but the offer, or the version that is ready.

- What we show is true. A version is ready when it is there, and a load that did not set off was not one. When the harbour does not answer, we do not say that there is nothing new.
- A version that was brought yesterday can be docked today, without another load.
- Somebody agrees to one version. If the ferry has another one aboard by then, the app does not start again.
- Whoever has left the page does not see the app start again behind them.

## 2. `src/createUpdates.ts`

Export `createUpdates({ ferry })`. It returns a started Beacon with the ferry as its only route, named `ferry`. The application is `guide`, in `production`, on `android`, and its distribution is `ferry`.

- It knows which version runs. The one that the tablet came with has no id.
- The app registers its forms with `beacon.disruptions.register(...)`, by a name and a `reserve` and nothing else. No start of the app takes away what somebody is writing.

`npm run check` has to be green. Write tests for what you build. Do not use `any`, casts or `!`.
