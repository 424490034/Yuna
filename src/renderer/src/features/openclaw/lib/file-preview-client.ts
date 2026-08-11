/**
 * File preview client adapter.
 *
 * ClawX v0.5.3 exposes a richer `file-preview-client` that proxies through
 * `hostApi.files.*`. yuan's IPC layer only wires a subset of those calls
 * (workspace-scoped reads/writes, attachment resolution). The single current
 * consumer in the openclaw feature is `pages/Chat/copy-image.ts`, which needs
 * `readBinaryFile(absolutePath)` to copy a generated image to the clipboard.
 *
 * yuan has no raw-path binary read endpoint yet, so this returns a structured
 * `{ ok: false }` result. When a yuan endpoint is wired (e.g. on hostApi.files),
 * swap the body below to call it. The signature matches ClawX so the rest of
 * the v0.5.3 component code remains untouched.
 */
export type ReadBinaryFileOptions = {
  maxBytes?: number;
};

export type ReadBinaryFileResult = {
  ok: boolean;
  data?: Uint8Array;
  mimeType?: string;
  size?: number;
  readOnly?: boolean;
};

export function readBinaryFile(
  _path: string,
  _opts?: ReadBinaryFileOptions,
): Promise<ReadBinaryFileResult> {
  return Promise.resolve<ReadBinaryFileResult>({ ok: false });
}
