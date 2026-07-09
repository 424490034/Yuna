declare module 'unzip' {
  import { Transform } from 'stream';
  export function Extract(opts: { path: string }): Transform;
  export function Parse(): Transform;
}
