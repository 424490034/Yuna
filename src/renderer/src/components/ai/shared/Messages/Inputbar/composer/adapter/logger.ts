export const logger = {
  info: (msg: string, ...args: unknown[]) => console.log(`[ChatComposer] ${msg}`, ...args),
  warn: (msg: string, ...args: unknown[]) => console.warn(`[ChatComposer] ${msg}`, ...args),
  error: (msg: string, ...args: unknown[]) => console.error(`[ChatComposer] ${msg}`, ...args),
  withContext: (ctx: string) => ({
    info: (msg: string, ...args: unknown[]) => console.log(`[ChatComposer:${ctx}] ${msg}`, ...args),
    warn: (msg: string, ...args: unknown[]) => console.warn(`[ChatComposer:${ctx}] ${msg}`, ...args),
    error: (msg: string, ...args: unknown[]) => console.error(`[ChatComposer:${ctx}] ${msg}`, ...args),
  }),
};