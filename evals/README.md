# Do the skills help?

`run.mjs` gives an agent that has never seen this repository a small app and one ticket, with the skills of the package or without them. Tests that the agent does not see grade the work. `pnpm test:evals` proves that the ticket can be solved and that the app does not solve it by itself. The runs with agents are made by hand.

## What came out

One round with a small model on 26 December 2026, two runs with the skills and two without.

| Ticket  | About                                                                                                               | With the skills | Without them    |
| ------- | ------------------------------------------------------------------------------------------------------------------- | --------------- | --------------- |
| `ferry` | a route over an updater that says "asked for" and not "there", keeps what it brought, and restarts into what it has | 11 of 11, twice | 11 of 11, twice |

**It shows no difference.** The types, their comments and the README in the package were enough for this ticket. It was built around four traps: a load that has only set off, a version from before the restart, another version aboard than the one somebody agreed to, and a restart after they left. All four runs got all of them right.

- Two things no test asked for: both runs with the skills, and one of the two without, said that one session holds the ferry (`exclusive`).
- All four runs answered `indeterminate` when the ferry throws, where the solution lets the command fail. Both are honest, and `indeterminate` is the more careful one.
- The agents needed as much with the skills (177,000 and 194,000 tokens) as without (175,000 and 190,000).
- They were started from a session inside this repository, and its `AGENTS.md` may have been in front of them. These runs are not as clean as an agent on another machine.

The next ticket has to be one that goes wrong without the skills. A forced upgrade and a journal in one app may be such a one: the parts are on three pages, and nothing in the types connects them.
