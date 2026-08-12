/**
 * File preview client adapter.
 *
 * 通过 IPC file:readBinary 读取原始路径二进制文件（沙箱路径解析由主进程负责）。
 * 当前唯一消费方是 pages/Chat/copy-image.ts（复制生成图片到剪贴板）。
 */
import { invokeIpc } from './api-client';

export type ReadBinaryFileOptions = {
  maxBytes?: number;
};

export type ReadBinaryFileResult = {
  ok: boolean;
  data?: Uint8Array;
  mimeType?: string;
  size?: number;
  readOnly?: boolean;
  error?: string;
};

export function readBinaryFile(
  path: string,
  opts?: ReadBinaryFileOptions,
): Promise<ReadBinaryFileResult> {
  return invokeIpc<ReadBinaryFileResult>('file:readBinary', path, opts);
}
