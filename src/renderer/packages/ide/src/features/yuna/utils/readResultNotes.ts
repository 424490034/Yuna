/**
 * read 结果警告行装配纯函数。
 *
 * 只消费内核 details 中真实存在的字段：解析路径、路径纠正、首行超限、截断与分页、
 * 内核 notes。字段缺失即不产出对应行，避免占位或拼接假信息。
 */

import type { TFunction } from '../i18n';
import type { ToolReadDetails } from '../../../../../../../shared/ide/toolRenderDetails';

/** 警告行放置位置：head 追加在卡片头部，tail 追加在内容之后 */
export type ReadNotePlacement = 'head' | 'tail';

/** 单条 read 警告行 */
export interface ReadNoteLine {
  /** 稳定去重键 */
  key: string;
  /** 展示文本 */
  text: string;
  /** 放置位置 */
  placement: ReadNotePlacement;
}

/** 字节数格式化：B/KB/MB，非有限值返回空串 */
export function formatReadBytes(bytes: number | undefined): string {
  if (bytes === undefined || !Number.isFinite(bytes) || bytes < 0) {
    return '';
  }
  if (bytes < 1024) {
    return `${bytes} B`;
  }
  if (bytes < 1024 * 1024) {
    const kb = bytes / 1024;
    return `${Number.isInteger(kb) ? kb : kb.toFixed(1)} KB`;
  }
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/**
 * 依据 read details 装配警告行。
 * @param details 归一化 read 细节（缺失时返回空数组）
 * @param t 翻译函数
 * @returns 去重后的警告行
 */
export function buildReadNoteLines(
  details: ToolReadDetails | null | undefined,
  t: TFunction
): ReadNoteLine[] {
  if (!details) {
    return [];
  }
  const lines: ReadNoteLine[] = [];

  // info 真实解析路径：内核给出才展示，放在头部
  if (details.resolvedPath) {
    lines.push({
      key: 'resolved-path',
      text: t('agent.toolCard.read.resolvedPath', { path: details.resolvedPath }),
      placement: 'head',
    });
  }

  // info 入参路径被纠正：存在完整 from/to 才展示
  if (details.suffixResolution) {
    lines.push({
      key: 'corrected-path',
      text: t('agent.toolCard.read.correctedFrom', {
        from: details.suffixResolution.from,
        to: details.suffixResolution.to,
      }),
      placement: 'head',
    });
  }

  // info 首行超限优先于普通截断：内核单独标记
  if (details.firstLineExceedsLimit) {
    const size = formatReadBytes(details.outputBytes ?? details.totalBytes);
    lines.push({
      key: 'first-line-exceeds',
      text: size
        ? t('agent.toolCard.read.firstLineExceeds', { size })
        : t('agent.toolCard.read.firstLineExceedsGeneric'),
      placement: 'tail',
    });
  } else if (details.truncated) {
    lines.push({
      key: 'truncated',
      text: buildTruncationText(details, t),
      placement: 'tail',
    });
  }

  // info 分页续读：内核给出下一偏移才展示
  if (details.nextOffset !== undefined) {
    lines.push({
      key: 'next-offset',
      text: t('agent.toolCard.read.continueAt', { offset: details.nextOffset }),
      placement: 'tail',
    });
  }

  // info 内核 notes：原样展示，不翻译不拼接
  for (let i = 0; i < (details.notes?.length ?? 0); i += 1) {
    const note = details.notes?.[i];
    if (note) {
      lines.push({ key: `note-${i}`, text: note, placement: 'tail' });
    }
  }

  return dedupeByText(lines);
}

/** 按截断维度生成截断提示；计数缺失时回落通用文案 */
function buildTruncationText(details: ToolReadDetails, t: TFunction): string {
  if (
    details.truncatedBy === 'lines' &&
    details.outputLines !== undefined &&
    details.totalLines !== undefined
  ) {
    return t('agent.toolCard.read.truncatedByLines', {
      shown: details.outputLines,
      total: details.totalLines,
    });
  }
  if (
    details.truncatedBy === 'bytes' &&
    details.totalBytes !== undefined &&
    details.outputBytes !== undefined
  ) {
    return t('agent.toolCard.read.truncatedByBytes', {
      shown: formatReadBytes(details.outputBytes),
      total: formatReadBytes(details.totalBytes),
    });
  }
  if (details.truncatedBy === 'middle') {
    const lines = details.elidedLines;
    const bytes = formatReadBytes(details.elidedBytes);
    if (lines !== undefined || bytes) {
      return t('agent.toolCard.read.truncatedByMiddle', {
        lines: lines ?? 0,
        bytes: bytes || '0 B',
      });
    }
  }
  return t('agent.toolCard.read.truncated');
}

/** 按文本去重，保留首次出现顺序 */
function dedupeByText(lines: ReadNoteLine[]): ReadNoteLine[] {
  const seen = new Set<string>();
  const out: ReadNoteLine[] = [];
  for (const line of lines) {
    if (seen.has(line.text)) {
      continue;
    }
    seen.add(line.text);
    out.push(line);
  }
  return out;
}
