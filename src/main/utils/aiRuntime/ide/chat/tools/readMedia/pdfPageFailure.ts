/**
 * pdfPageFailure — PDF 页图渲染失败的分类与提示文案。
 *
 * 渲染命令失败时先看 pdftocairo 诊断，再按需探测页数；
 * 所有分支都返回可操作的明确错误，不向调用方抛出。
 */

import { PDF_PAGE_MAX_EDGE, classifyPdfRendererDiagnostics } from './pdfPageCore';
import type { PdfProbe } from './pdfPageProbe';

/** 页图失败分类 */
export type PdfPageFailureKind =
  | 'renderer-missing'
  | 'out-of-range'
  | 'file-missing'
  | 'file-too-large'
  | 'timeout'
  | 'page-not-found'
  | 'corrupt'
  | 'encrypted'
  | 'render-failed'
  | 'too-large';

/** 页图失败结果 */
export interface PdfPageFailure {
  ok: false;
  kind: PdfPageFailureKind;
  message: string;
}

/** 构造失败结果 */
export function pdfPageFailure(kind: PdfPageFailureKind, message: string): PdfPageFailure {
  return { ok: false, kind, message };
}

/** 渲染器缺失提示 */
export function missingRendererFailure(): PdfPageFailure {
  return pdfPageFailure(
    'renderer-missing',
    '未检测到 PDF 页面渲染工具（pdftocairo）。' +
      '请安装 poppler-utils 并确保其位于 PATH 中，或把目标页另存为 PNG 后读取。',
  );
}

/** 源文件缺失提示 */
export function missingFileFailure(filePath: string): PdfPageFailure {
  return pdfPageFailure('file-missing', `PDF 文件不存在或不可读：${filePath}`);
}

/** 源文件超大提示 */
export function oversizedSourceFailure(bytes: number, maxBytes: number): PdfPageFailure {
  return pdfPageFailure(
    'file-too-large',
    `PDF 大小 ${bytes} 字节，超过单页渲染上限 ${maxBytes} 字节；请先拆分或压缩 PDF。`,
  );
}

/** 命令超时提示 */
export function timeoutFailure(page: number): PdfPageFailure {
  return pdfPageFailure(
    'timeout',
    `PDF 第 ${page} 页渲染超时；请降低页面复杂度、拆分 PDF 或稍后重试。`,
  );
}

/** 输出超限提示 */
export function oversizedOutputFailure(page: number, bytes: number, maxBytes: number): PdfPageFailure {
  return pdfPageFailure(
    'too-large',
    `PDF 第 ${page} 页渲染结果过大（${bytes} 字节 > ${maxBytes} 字节，长边上限 ${PDF_PAGE_MAX_EDGE}px）。` +
      '请先裁剪 PDF 页面或另存为更小的图片后读取。',
  );
}

/** 分类诊断对应的失败 */
function diagnosedFailure(
  kind: NonNullable<ReturnType<typeof classifyPdfRendererDiagnostics>>,
  page: number,
): PdfPageFailure {
  if (kind === 'encrypted') {
    return pdfPageFailure('encrypted', `PDF 已加密，无法渲染第 ${page} 页；请先解除密码保护。`);
  }
  if (kind === 'corrupt') {
    return pdfPageFailure('corrupt', `PDF 文件损坏或不是有效 PDF，无法渲染第 ${page} 页。`);
  }
  return pdfPageFailure('page-not-found', `PDF 中不存在第 ${page} 页，请确认页号或读取全文后再选择。`);
}

/** 探测页数并判定缺页/损坏/加密 */
async function probeFailure(input: {
  page: number;
  filePath: string;
  probePdf: PdfProbe;
}): Promise<PdfPageFailure | null> {
  const probe = await input.probePdf(input.filePath).catch(() => null);
  if (!probe) {
    return null;
  }
  if (probe.ok) {
    return input.page > probe.pages
      ? diagnosedFailure('page-not-found', input.page)
      : null;
  }
  if (probe.kind === 'corrupt') {
    return diagnosedFailure('corrupt', input.page);
  }
  if (probe.kind === 'encrypted') {
    return diagnosedFailure('encrypted', input.page);
  }
  return null;
}

/** 渲染命令非零退出时解析失败分类 */
export async function resolveCommandFailure(input: {
  page: number;
  filePath: string;
  code: number;
  stderr: string;
  timedOut: boolean;
  probePdf: PdfProbe;
}): Promise<PdfPageFailure> {
  if (input.timedOut) {
    return timeoutFailure(input.page);
  }
  const diagnostic = classifyPdfRendererDiagnostics(input.stderr);
  if (diagnostic) {
    return diagnosedFailure(diagnostic, input.page);
  }
  const probed = await probeFailure(input);
  if (probed) {
    return probed;
  }
  const detail = input.stderr.trim().slice(-300) || `exit ${input.code}`;
  return pdfPageFailure(
    'render-failed',
    `PDF 第 ${input.page} 页渲染失败（pdftocairo 退出码 ${input.code}）：${detail}。` +
      '请确认 PDF 未加密且页号存在，或把目标页另存为 PNG 后读取。',
  );
}

/** 未生成输出图片的失败 */
export function emptyOutputFailure(page: number): PdfPageFailure {
  return pdfPageFailure(
    'render-failed',
    `PDF 第 ${page} 页渲染失败：未生成图片。请把目标页另存为 PNG 后读取。`,
  );
}
