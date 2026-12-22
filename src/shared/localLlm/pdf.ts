/**
 * PDF 附件与读取的共享约定。
 */

// 可附加进对话的 PDF 最大字节数（磁盘上的文件由读取工具限制）
export const MAX_PDF_ATTACH_BYTES = 50 * 1024 * 1024;

// 按类型或文件名判断是否 PDF（拖放的文件常没有类型）
export function isPdfFile(file: { name: string; type: string }): boolean {
  return file.type === 'application/pdf' || /\.pdf$/i.test(file.name);
}

// 附件文本结果
export type PdfAttachmentResult =
  | {
      ok: true;
      // 带页标记的文本
      text: string;
      pageCount: number;
      pagesIncluded: number;
      // 文本因字符上限在文件中部截断
      cut: boolean;
    }
  | { ok: false; error: string };
