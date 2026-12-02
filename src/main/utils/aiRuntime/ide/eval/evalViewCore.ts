import type {
  EvalOutputLimits,
  EvalTruncationMarker,
  EvalValueKind,
  EvalViewEntry,
} from './evalTypes';

// 视图字节上限的可配置面
type EvalViewLimits = Pick<EvalOutputLimits, 'maxViews' | 'maxViewBytes'>;

// 视图截断结果
export interface EvalViewsCapResult {
  // 保留的视图
  views: EvalViewEntry[];
  // 视图截断标记
  markers: EvalTruncationMarker[];
  // 丢弃的视图数量
  omittedViews: number;
  // 丢弃视图的 JSON 字节数
  omittedBytes: number;
  // 是否发生视图截断
  truncated: boolean;
}

// 计算单个视图 JSON 的 UTF-8 字节数
function viewJsonBytes(entry: EvalViewEntry): number {
  return Buffer.byteLength(JSON.stringify(entry.view), 'utf8');
}

// 从序列化文本构造 JSON 视图，超字节上限或非结构化时返回 undefined
export function buildEvalJsonView(input: {
  // 值类别
  kind: EvalValueKind;
  // 序列化文本
  text: string;
  // 字节上限
  maxViewBytes: number;
}): EvalViewEntry | undefined {
  if (input.kind !== 'object' && input.kind !== 'array') {
    return undefined;
  }
  if (Buffer.byteLength(input.text, 'utf8') > input.maxViewBytes) {
    return undefined;
  }
  let value: unknown;
  try {
    value = JSON.parse(input.text) as unknown;
  } catch {
    return undefined;
  }
  if (value === null || typeof value !== 'object') {
    return undefined;
  }
  return { text: input.text, view: { kind: 'json', value } };
}

// 按数量与单段字节上限裁剪视图集合
export function capEvalViews(
  views: readonly EvalViewEntry[] | undefined,
  limits: EvalViewLimits,
): EvalViewsCapResult {
  const kept: EvalViewEntry[] = [];
  let omittedViews = 0;
  let omittedBytes = 0;
  for (const entry of views ?? []) {
    const bytes = viewJsonBytes(entry);
    if (kept.length >= limits.maxViews || bytes > limits.maxViewBytes) {
      omittedViews += 1;
      omittedBytes += bytes;
      continue;
    }
    kept.push(entry);
  }
  const markers: EvalTruncationMarker[] =
    omittedViews > 0
      ? [{ reason: 'views', omittedLines: 0, omittedBytes, omittedItems: omittedViews }]
      : [];
  return {
    views: kept,
    markers,
    omittedViews,
    omittedBytes,
    truncated: omittedViews > 0,
  };
}
