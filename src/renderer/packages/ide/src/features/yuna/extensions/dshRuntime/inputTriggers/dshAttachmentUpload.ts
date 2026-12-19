/** DSH 官方文件上传契约的渲染端适配。 */

import type { ComposerSegment } from '../../../utils/composerSegments';
import type { SubmitAttachment } from './dshInputTriggerTypes';
import { rememberDshUploadedAttachment } from './dshUploadedAttachmentRegistry';

/** 通过主进程官方上传桥得到的文件 receipt。 */
export interface DshUploadedAttachment {
  readonly receiptId: string;
  readonly name: string;
  readonly attachmentId: string;
  readonly file: unknown;
}

/** 上传失败时保留 RPC 稳定错误码。 */
export class DshAttachmentUploadError extends Error {
  readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = 'DshAttachmentUploadError';
    this.code = code;
  }
}

/** 组合器中可作为 DSH 文件附件提交的片段。 */
export type DshAttachmentSegment = Extract<ComposerSegment, { kind: 'file' }> & {
  readonly source: 'uploaded-attachment';
  readonly attachmentId: string;
};

/** 从不可变提交快照中提取真实上传附件，普通工作区引用不会误入官方上传。 */
export function readDshAttachmentSegments(
  segments: readonly ComposerSegment[],
): readonly DshAttachmentSegment[] {
  const attachments: DshAttachmentSegment[] = [];
  for (const segment of segments) {
    if (segment.kind !== 'file' || segment.source !== 'uploaded-attachment') continue;
    const attachmentId = segment.attachmentId?.trim();
    if (!attachmentId) continue;
    attachments.push({ ...segment, source: 'uploaded-attachment', attachmentId });
  }
  return attachments;
}

/** 为一次 RPC 上传生成稳定请求标识。 */
function newUploadRequestId(): string {
  return globalThis.crypto?.randomUUID?.() ??
    `dsh-upload-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

/** 把主进程响应收窄为官方 receipt 结果。 */
function readUploadResponse(
  raw: unknown,
  name: string,
  attachmentId: string,
): DshUploadedAttachment {
  if (!raw || typeof raw !== 'object') {
    throw new DshAttachmentUploadError('dsh-file-upload-failed', '文件上传返回无效响应');
  }
  const value = raw as Record<string, unknown>;
  if (value.ok === false) {
    const code = typeof value.error === 'string' ? value.error : 'dsh-file-upload-failed';
    const message = typeof value.message === 'string' ? value.message : `DSH 文件上传失败：${code}`;
    throw new DshAttachmentUploadError(code, message);
  }
  if (
    value.ok !== true ||
    typeof value.receiptId !== 'string' ||
    value.receiptId.length === 0 ||
    !value.file ||
    typeof value.file !== 'object'
  ) {
    throw new DshAttachmentUploadError('dsh-file-upload-failed', '官方文件上传缺少有效 receipt');
  }
  return { receiptId: value.receiptId, file: value.file, name, attachmentId };
}

/** 上传一份快照附件；取消会调用主进程取消口，且响应竞态不会泄漏 receipt。 */
export async function uploadDshAttachment(input: {
  readonly threadId: string;
  readonly cwd?: string | null;
  readonly segment: DshAttachmentSegment;
  readonly signal: AbortSignal;
}): Promise<DshUploadedAttachment> {
  const shell = typeof window !== 'undefined' ? window.yunaShell : undefined;
  if (!shell) {
    throw new DshAttachmentUploadError('dsh-shell-unavailable', '当前界面没有可用的桌面 shell');
  }
  if (input.signal.aborted) {
    throw new DshAttachmentUploadError('upload-aborted', 'DSH 文件上传已取消');
  }
  const requestId = newUploadRequestId();
  const cancel = (): void => {
    void shell.invoke('dsh:cancelUpload', { requestId }).catch(() => undefined);
  };
  input.signal.addEventListener('abort', cancel, { once: true });
  try {
    const response = await shell.invoke('dsh:uploadFile', {
      requestId,
      threadId: input.threadId,
      attachmentId: input.segment.attachmentId,
      ...(input.cwd ? { cwd: input.cwd } : {}),
    });
    if (input.signal.aborted) {
      throw new DshAttachmentUploadError('upload-aborted', 'DSH 文件上传已取消');
    }
    const uploaded = readUploadResponse(response, input.segment.name ?? input.segment.path, input.segment.attachmentId);
    rememberDshUploadedAttachment({ ...uploaded, relPath: input.segment.path });
    return uploaded;
  } finally {
    input.signal.removeEventListener('abort', cancel);
  }
}

/** 按输入顺序上传已经冻结的附件，并把官方 receipt 投影为命令附件。 */
export async function uploadDshAttachmentSegments(input: {
  readonly threadId: string;
  readonly cwd?: string | null;
  readonly attachments: readonly DshAttachmentSegment[];
  readonly signal: AbortSignal;
}): Promise<SubmitAttachment[]> {
  const uploaded: SubmitAttachment[] = [];
  for (const segment of input.attachments) {
    if (input.signal.aborted) {
      throw new DshAttachmentUploadError('upload-aborted', 'DSH 文件上传已取消');
    }
    const receipt = await uploadDshAttachment({ ...input, segment });
    uploaded.push({ type: 'file', receiptId: receipt.receiptId });
  }
  return uploaded;
}

/** 从 Composer 快照识别并上传真实附件；普通文件引用不会进入官方链路。 */
export function serializeDshUploadedAttachments(input: {
  readonly threadId: string;
  readonly cwd?: string | null;
  readonly segments: readonly ComposerSegment[];
  readonly signal: AbortSignal;
}): Promise<SubmitAttachment[]> {
  return uploadDshAttachmentSegments({
    ...input,
    attachments: readDshAttachmentSegments(input.segments),
  });
}


