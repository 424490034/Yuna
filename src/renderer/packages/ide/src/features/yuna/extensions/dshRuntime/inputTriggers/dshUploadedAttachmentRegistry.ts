/** DSH 上传回执在渲染端的短期身份映射。 */

/** 通过官方上传桥得到的完整文件描述。 */
export interface DshUploadedAttachmentRecord {
  readonly receiptId: string;
  readonly name: string;
  readonly attachmentId: string;
  readonly file: unknown;
  /** IDE 受控附件目录中的相对路径。 */
  readonly relPath?: string;
}

/** 有界登记表，避免长时间会话中未显式释放的回执无限累积。 */
const uploadedAttachments = new Map<string, DshUploadedAttachmentRecord>();
const MAX_UPLOADED_ATTACHMENTS = 1024;

/** 登记一份有效回执；同一 receipt 必须指向同一个文件身份。 */
export function rememberDshUploadedAttachment(record: DshUploadedAttachmentRecord): void {
  const receiptId = record.receiptId.trim();
  const attachmentId = record.attachmentId.trim();
  const name = record.name.trim();
  if (!receiptId || !attachmentId || !name || !record.file || typeof record.file !== 'object') {
    throw new Error('DSH uploaded attachment record is invalid');
  }
  const previous = uploadedAttachments.get(receiptId);
  if (previous) {
    if (previous.attachmentId === attachmentId && previous.file === record.file && previous.name === name) return;
    throw new Error(`DSH upload receipt "${receiptId}" conflicts with an existing record`);
  }
  uploadedAttachments.set(receiptId, { ...record, receiptId, attachmentId, name });
  while (uploadedAttachments.size > MAX_UPLOADED_ATTACHMENTS) {
    const oldest = uploadedAttachments.keys().next().value as string | undefined;
    if (oldest === undefined) break;
    uploadedAttachments.delete(oldest);
  }
}

/** 读取官方文件回执映射。 */
export function readDshUploadedAttachment(receiptId: string): DshUploadedAttachmentRecord | undefined {
  const normalized = receiptId.trim();
  return normalized ? uploadedAttachments.get(normalized) : undefined;
}

/** 释放已经完成消费或明确取消的回执。 */
export function releaseDshUploadedAttachments(receiptIds: Iterable<string>): void {
  for (const receiptId of receiptIds) uploadedAttachments.delete(receiptId.trim());
}

/** 仅供测试和窗口销毁时清空进程内登记。 */
export function clearDshUploadedAttachments(): void {
  uploadedAttachments.clear();
}

