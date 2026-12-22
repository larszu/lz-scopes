// The whole LZ Scopes as one page of text, for the laptop in the single-file build: there is no page next
// door to open. vite.simulator.config.ts puts it in here; everywhere else the laptop loads ./index.html.
export const appPage = async (): Promise<string> => '';
