declare module 'sqlite-vec' {
  export function getLoadablePath(): string;
  export function load(db: unknown): void;
}
