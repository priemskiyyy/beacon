import type { ACTS } from "src/laws/listActs.fixture";

/** One thing that an application, its authority, its provider, its storage or the time does. The list is the only place that names them, so none is left unplayed. */
export type Act = (typeof ACTS)[number];
