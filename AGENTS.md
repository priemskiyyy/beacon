# Agent guide

Beacon is a typed, reactive runtime for release awareness and update
coordination, with adapters for the providers that carry an update. Its
siblings are Trace, Reach, Flare and Simulcast, and it follows their
conventions. Before changing code, read `CONTRIBUTING.md` for layout, style and
the adapter rules, `docs/internals/architecture.md` for the invariants, and the
tests beside the file you touch. Where this file and `CONTRIBUTING.md` differ,
`CONTRIBUTING.md` wins.

- The model: one `Beacon` per application over named `routes`. The core owns
  the session, the running facts, the shared reads, selection, support, the
  commands, the disruption participants, the journal and the diagnostics. An
  adapter maps one provider and nothing more. The core never branches on an
  adapter's name.
- The promises about people come first. An older or incomparable version is
  never offered as newer. One command that replaces the app runs at a time, and
  only after every participant made room, so nobody loses what they are
  writing. A command that may have taken effect is never sent again by itself.
  What is not known is said to be unknown, and never guessed.
- A receipt names what the provider accepted. Nothing but a reader changes what
  is running, and nothing claims that an update was installed.
- `docs/decisions.md` lists what is narrower than the specification, what was
  refused and what is not built, and `docs/limits.md` what is not promised.
  Neither is a bug. Read them before you report one.
- SDKs are injected by the application and typed structurally, so no package
  imports one. A fake is modelled on a named version of its SDK: read that
  source in `node_modules` before you change either.
- Beacon never throws into its host from a callback. Only misconfiguration and
  use after `dispose()` throw.
- A public name, type or answer changes only when the owner says so, also to
  fix a bug. Write the question down, with what you recommend.
- Style: `CONTRIBUTING.md` has the rules, and ESLint enforces what it can. No
  inline comment can switch a rule off. The ones that are easy to miss: no
  `as`, no `readonly`, no `switch`, no logical assignment, no `void`, `src/...`
  imports, time only from the Beacon clock, and nothing that Hermes lacks.
- A test is named after the row of the specification it proves, such as
  `SAFE-03`, and `node scripts/verify-scenarios.mjs --write` updates the table.
  Watch a new test fail before you trust it. When the implementation came
  first, break it on purpose and confirm the test goes red. A mistake worth
  remembering goes into `scripts/mutants.mjs`.
- Before you call something a fix, ask what it takes away: after a restart of
  the app, while the provider stays broken, and when a listener does the same
  thing at every failure. Count the calls of the provider and the reloads.
- `docs/verification.md` says what never ran. Move a line from there only when
  it really ran, and never call a fake or a simulator a device.
- Use plain punctuation and no em dashes in code, comments, prose and commit
  messages.
- Verify with `pnpm check`. Do not commit, push or publish unless asked, and
  never add an agent attribution trailer or footer anywhere.
