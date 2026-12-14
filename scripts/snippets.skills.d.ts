// Names the skills' snippets use without declaring, as an application would
// have them. A skill sees these and not the documentation's names, so a fence
// that leans on a name it never imports fails here, as it would for the reader
// who copies it. No import or export: `declare module` declares a package here.
/// <reference types="vite/client" />

// The vendor SDK the write-adapter skill wraps.
declare module "ota-sdk" {
  export class OtaClient {
    constructor(options: { deploymentKey: string });
    latest(): Promise<{ id: string } | null>;
    download(id: string): Promise<void>;
    onDownloaded(listener: (id: string) => void): () => void;
    restart(): Promise<void>;
  }
}
