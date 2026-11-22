/**
 * magicNativeResultCore — 解析 worker 原生 magic 返回值。
 *
 * worker 结果结构可能随版本变化，这里只接受可验证的 content/details 形状；
 * 缺少成功 diff 或显式 isError 时一律按失败处理，绝不以空 diff 冒充成功。
 */

/** 原生单文件结果 */
export interface NativeMagicSectionOutcome {
  /** 真实 diff（成功时非空） */
  diff: string;
  /** 首个变更行号 */
  firstChangedLine?: number;
  /** 失败原因（成功缺省） */
  failure?: string;
}

/** worker 结果最小形状 */
interface NativeMagicShapedResult {
  content?: Array<{ text?: unknown }>;
  details?: {
    diff?: unknown;
    firstChangedLine?: unknown;
    perFileResults?: Array<{
      path?: unknown;
      diff?: unknown;
      isError?: unknown;
      errorText?: unknown;
      firstChangedLine?: unknown;
    }>;
  };
  isError?: unknown;
}

/** 拼接内容块文本（失败原因展示用） */
function contentText(result: NativeMagicShapedResult): string {
  return (result.content ?? [])
    .map((block) => (typeof block.text === 'string' ? block.text : ''))
    .filter((text) => text !== '')
    .join('\n');
}

/** 读取首个变更行号（非有限正整数时缺省） */
function firstChangedLine(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : undefined;
}

/**
 * 解析 worker 原生 magic 返回值；路径匹配优先，缺失时回落到唯一逐文件结果。
 * @param raw worker 原始结果
 * @param path 目标文件路径
 * @returns 单文件结果（失败带原因）
 */
export function interpretNativeMagicResult(
  raw: unknown,
  path: string,
): NativeMagicSectionOutcome {
  const shaped = (raw ?? {}) as NativeMagicShapedResult;
  const perFile = Array.isArray(shaped.details?.perFileResults)
    ? shaped.details?.perFileResults
    : [];
  const matched =
    perFile.find((entry) => typeof entry.path === 'string' && entry.path === path) ??
    (perFile.length === 1 ? perFile[0] : undefined);
  if (matched !== undefined) {
    if (matched.isError === true) {
      const reason =
        typeof matched.errorText === 'string' && matched.errorText.trim() !== ''
          ? matched.errorText
          : contentText(shaped) || '原生 magic 未返回失败原因。';
      return { diff: '', failure: reason };
    }
    const diff = typeof matched.diff === 'string' ? matched.diff : '';
    if (diff.trim() === '') {
      return { diff: '', failure: '原生 magic 未返回文件 diff。' };
    }
    return {
      diff,
      ...(firstChangedLine(matched.firstChangedLine) !== undefined
        ? { firstChangedLine: firstChangedLine(matched.firstChangedLine) }
        : {}),
    };
  }
  if (shaped.isError === true) {
    return { diff: '', failure: contentText(shaped) || '原生 magic 执行失败。' };
  }
  const diff = typeof shaped.details?.diff === 'string' ? shaped.details.diff : '';
  if (diff.trim() === '') {
    return { diff: '', failure: contentText(shaped) || '原生 magic 未返回文件 diff。' };
  }
  return {
    diff,
    ...(firstChangedLine(shaped.details?.firstChangedLine) !== undefined
      ? { firstChangedLine: firstChangedLine(shaped.details?.firstChangedLine) }
      : {}),
  };
}
