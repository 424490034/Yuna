import { capEvalText } from './evalOutputCapCore';
import { resolveEvalLimits } from './evalLimitsCore';
import { buildEvalJsonView, capEvalViews } from './evalViewCore';
import type {
  EvalCellOutput,
  EvalOutputLimits,
  EvalTruncationMarker,
  EvalValueKind,
} from './evalTypes';

// 序列化过程中的截断状态
interface SerializeState {
  limits: EvalOutputLimits;
  seen: WeakSet<object>;
  truncated: boolean;
  markers: EvalTruncationMarker[];
}

// 记录一次结构化截断标记
function addMarker(
  state: SerializeState,
  reason: EvalTruncationMarker['reason'],
  omittedItems: number,
): void {
  state.truncated = true;
  state.markers.push({ reason, omittedLines: 0, omittedBytes: 0, omittedItems });
}

// 序列化普通值，遇到循环引用或超限时写入标记
function serializeValue(value: unknown, state: SerializeState, depth: number): string {
  if (value === undefined) {
    return 'undefined';
  }
  if (value === null) {
    return 'null';
  }
  if (typeof value === 'string') {
    return JSON.stringify(value);
  }
  if (typeof value === 'number') {
    if (Number.isNaN(value)) {
      return 'NaN';
    }
    if (Object.is(value, -0)) {
      return '-0';
    }
    return String(value);
  }
  if (typeof value === 'boolean') {
    return String(value);
  }
  if (typeof value === 'bigint') {
    return `${value.toString()}n`;
  }
  if (typeof value === 'symbol') {
    return value.toString();
  }
  if (typeof value === 'function') {
    return `[Function ${value.name || 'anonymous'}]`;
  }
  if (typeof value !== 'object') {
    return String(value);
  }
  if (value instanceof Error) {
    return `${value.name}: ${value.message}`;
  }
  if (depth >= state.limits.maxDepth) {
    addMarker(state, 'depth', 0);
    return '… [depth limit]';
  }
  if (state.seen.has(value)) {
    return '[Circular]';
  }

  state.seen.add(value);
  try {
    if (Array.isArray(value)) {
      const kept = value.slice(0, state.limits.maxArrayItems);
      const omitted = Math.max(0, value.length - kept.length);
      const items = kept.map((item) => serializeValue(item, state, depth + 1));
      if (omitted > 0) {
        addMarker(state, 'items', omitted);
        items.push(`… [${omitted} items omitted]`);
      }
      return `[${items.join(',')}]`;
    }

    const keys = Object.keys(value);
    const keptKeys = keys.slice(0, state.limits.maxObjectKeys);
    const omitted = Math.max(0, keys.length - keptKeys.length);
    const pairs = keptKeys.map((key) => {
      const entry = (value as Record<string, unknown>)[key];
      return `${JSON.stringify(key)}:${serializeValue(entry, state, depth + 1)}`;
    });
    if (omitted > 0) {
      addMarker(state, 'items', omitted);
      pairs.push(`… [${omitted} keys omitted]`);
    }
    return `{${pairs.join(',')}}`;
  } finally {
    state.seen.delete(value);
  }
}

// 判定宿主值的输出类别
function detectValueKind(value: unknown): EvalValueKind {
  if (value === undefined) {
    return 'undefined';
  }
  if (value === null) {
    return 'null';
  }
  if (typeof value === 'boolean') {
    return 'boolean';
  }
  if (typeof value === 'number') {
    return 'number';
  }
  if (typeof value === 'bigint') {
    return 'bigint';
  }
  if (typeof value === 'string') {
    return 'string';
  }
  if (typeof value === 'symbol') {
    return 'symbol';
  }
  if (typeof value === 'function') {
    return 'function';
  }
  if (Array.isArray(value)) {
    return 'array';
  }
  if (value instanceof Error) {
    return 'error';
  }
  if (typeof value === 'object') {
    return 'object';
  }
  return 'unknown';
}

// 将宿主值格式化为受上限约束的可读输出
export function formatEvalValue(
  value: unknown,
  overrides?: Partial<EvalOutputLimits>,
): EvalCellOutput {
  const limits = resolveEvalLimits(overrides);
  const kind = detectValueKind(value);
  const state: SerializeState = {
    limits,
    seen: new WeakSet<object>(),
    truncated: false,
    markers: [],
  };

  const rawText = typeof value === 'string' ? value : serializeValue(value, state, 0);
  const capped = capEvalText(rawText, limits);
  const view = capped.truncated
    ? undefined
    : buildEvalJsonView({ kind, text: capped.text, maxViewBytes: limits.maxViewBytes });
  const viewResult = capEvalViews(view ? [view] : [], limits);
  return {
    kind,
    text: capped.text,
    truncated: capped.truncated || state.truncated || viewResult.truncated,
    markers: [...state.markers, ...capped.markers, ...viewResult.markers],
    originalBytes: capped.originalBytes,
    originalLines: capped.originalLines,
    nextOffset: capped.nextOffset,
    ...(viewResult.views.length > 0 ? { views: viewResult.views } : {}),
  };
}
