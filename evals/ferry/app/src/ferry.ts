/** One version of our app, as the harbour names it. */
export type Parcel = {
  /** An old harbour leaves it out. */
  id?: string;
  mandatory: boolean;
};

/** The service that brings new versions of our app to the tablets. We cannot change it. */
export type Ferry = {
  /** What the harbour has for this tablet, or `null` when it has nothing newer. It rejects when the harbour does not answer. */
  look: () => Promise<Parcel | null>;
  /**
   * Asks for a parcel. It answers `true` when the ferry has set off, and `false`
   * when the tablet has no room. The parcel is there when `aboard` is told, a
   * minute later or never.
   */
  load: (id: string) => Promise<boolean>;
  /** The id of the parcel that is aboard now, or `null`. It stays aboard over a restart of the tablet, until it is docked or another one takes its place. */
  getAboard: () => Promise<string | null>;
  onAboard: (listener: (id: string) => void) => void;
  offAboard: (listener: (id: string) => void) => void;
  /** Starts the app again with whatever is aboard at that moment. A start that somebody makes by hand does the same. */
  dock: () => Promise<void>;
  /** The id of the parcel that runs, or `null` for the version the tablet came with. */
  running: () => string | null;
};
