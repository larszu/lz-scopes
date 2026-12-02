export function lanAddresses(ifaces?: Record<string, { family: string | number; internal: boolean; address: string }[] | undefined>): { name: string; address: string }[];
export function phoneInfo(o: { port: number; host: string; outputs: string[]; fmt?: string; out?: string; ifaces?: { name: string; address: string }[] }): {
  lan: boolean; port: number; outputs: string[]; urls: { name: string; url: string }[];
};
export function phonePage(lang?: string): string;
