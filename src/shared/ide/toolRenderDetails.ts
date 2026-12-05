/**
 * 工具结果渲染细节跨进程契约。
 *
 * 新消息通过结构化工具块的 renderDetails 可选字段与 tool_render_details 独立事件传递，
 * 不进入模型可见文本。旧消息可能仍带结果文本尾注，渲染层继续解码展示以兼容历史。
 * 字段缺失表示内核未提供该能力，渲染层不得补造（例如 19.4.0 worker 不产出 access/changes）。
 */

import {
  normalizeToolDiagnostics,
  type ToolDiagnostic,
} from './toolDiagnostics';

/** bash 运行对文件系统的影响等级 */
export type ToolAccessLevel = 'read' | 'write' | 'execute';

/** 单个文件改动的渲染描述（复用 edit/write 卡） */
export interface ToolRenderChange {
  /** 文件路径 */
  path: string;
  /** 新增行数 */
  additions: number;
  /** 删除行数 */
  deletions: number;
  /** 真实 unified diff（edit 形态） */
  diff?: string;
  /** 新内容（write / 新建形态） */
  newStr?: string;
  /** 是否新建文件 */
  isNew?: boolean;
  /** 首个变更行 */
  startLine?: number;
}

/** read 结果警告细节：仅透传内核 details 中真实存在的字段，缺失时渲染层不展示 */
export interface ToolReadDetails {
  /** 内核解析后的绝对路径（与调用参数不同时才由内核提供） */
  resolvedPath?: string;
  /** 入参路径纠正记录（后缀补全/替换） */
  suffixResolution?: { from: string; to: string };
  /** 首行超出单行预算 */
  firstLineExceedsLimit?: boolean;
  /** 结果是否被截断 */
  truncated?: boolean;
  /** 截断维度 */
  truncatedBy?: 'lines' | 'bytes' | 'middle';
  /** 源内容总行数 */
  totalLines?: number;
  /** 输出行数 */
  outputLines?: number;
  /** 源内容总字节数 */
  totalBytes?: number;
  /** 输出字节数 */
  outputBytes?: number;
  /** 中间省略行数 */
  elidedLines?: number;
  /** 中间省略字节数 */
  elidedBytes?: number;
  /** 分页续读的下一偏移 */
  nextOffset?: number;
  /** 内核附带的警告/备注文本 */
  notes?: string[];
}

/** 工具结果渲染细节 */
export interface ToolRenderDetails {
  /** 编辑预览提示（远程延迟预览等，非失败） */
  notice?: string;
  /** 跨 worktree 编辑提示 */
  checkoutNotice?: string;
  /** bash 运行影响等级 */
  access?: ToolAccessLevel;
  /** bash 运行改动的文件 */
  changes?: ToolRenderChange[];
  /** bash 执行退出码（0 为合法成功值，不得丢弃） */
  exitCode?: number;
  /** bash 执行耗时（毫秒） */
  durationMs?: number;
  /** bash 是否超时（仅 true 时记录） */
  timedOut?: boolean;
  /** read/write/edit 结果诊断（内核回注时存在） */
  diagnostics?: ToolDiagnostic[];
  /** find 语义检索结果原始细节（字段由渲染层纯函数解析，缺失即不展示） */
  find?: unknown;
  /** read 结果警告细节（仅真实字段，缺失即不展示警告行） */
  read?: ToolReadDetails;
}

/** 结果文本尾注标记前缀（HTML 注释，正文不可见） */
export const TOOL_RENDER_DETAILS_MARKER_PREFIX = '<!--yuna-tool-details:';

/** 结果文本尾注标记后缀 */
export const TOOL_RENDER_DETAILS_MARKER_SUFFIX = '-->';

/** 结果文本尾注标记匹配（前缀 + base64 载荷 + 后缀） */
const TOOL_RENDER_DETAILS_MARKER_RE =
  /<!--yuna-tool-details:([A-Za-z0-9+/=]+)-->/g;

/** 读取非空字符串（去首尾空白） */
function readTrimmedString(value: unknown): string | undefined {
  if (typeof value !== 'string') {
    return undefined;
  }
  const trimmed = value.trim();
  return trimmed ? trimmed : undefined;
}

/** 读取允许为空串的字符串 */
function readRawString(value: unknown): string | undefined {
  return typeof value === 'string' ? value : undefined;
}

/** 读取有限数值 */
function readFiniteNumber(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

/** 读取普通对象记录 */
function asRecord(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;
}

/** 读取对象或 JSON 字符串记录（无法解析返回 undefined） */
function asRecordOrJson(value: unknown): Record<string, unknown> | undefined {
  const record = asRecord(value);
  if (record) {
    return record;
  }
  if (typeof value !== 'string') {
    return undefined;
  }
  const trimmed = value.trim();
  if (!trimmed || (trimmed[0] !== '{' && trimmed[0] !== '[')) {
    return undefined;
  }
  try {
    return asRecord(JSON.parse(trimmed));
  } catch {
    return undefined;
  }
}

/** 读取数字或可解析为数字的字符串 */
function readNumberLike(value: unknown): number | undefined {
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : undefined;
  }
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!trimmed) {
      return undefined;
    }
    const parsed = Number(trimmed);
    return Number.isFinite(parsed) ? parsed : undefined;
  }
  return undefined;
}

/** 读取布尔或可解析为布尔的字符串（true/false/1/0） */
function readBooleanLike(value: unknown): boolean | undefined {
  if (typeof value === 'boolean') {
    return value;
  }
  if (typeof value === 'string') {
    const normalized = value.trim().toLowerCase();
    if (normalized === 'true' || normalized === '1') {
      return true;
    }
    if (normalized === 'false' || normalized === '0') {
      return false;
    }
  }
  return undefined;
}

/** 读取非空字符串数组（过滤空值，去重保序） */
function readStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) {
    return [];
  }
  const out: string[] = [];
  for (const item of value) {
    const text = readTrimmedString(item);
    if (text && !out.includes(text)) {
      out.push(text);
    }
  }
  return out;
}

/** 判定是否为合法截断维度 */
function isTruncatedBy(value: unknown): value is 'lines' | 'bytes' | 'middle' {
  return value === 'lines' || value === 'bytes' || value === 'middle';
}

/** 执行结果字段的嵌套容器键（兼容 details/metadata 包装） */
const NESTED_DETAIL_KEYS = ['meta', 'metadata', 'details'] as const;

/** 执行结果退出码字段别名 */
const EXIT_CODE_KEYS = ['exitCode', 'exit_code', 'code'] as const;

/** 执行结果耗时（毫秒）字段别名 */
const DURATION_MS_KEYS = [
  'durationMs',
  'duration_ms',
  'wallTimeMs',
  'wall_time_ms',
  'elapsedMs',
  'elapsed_ms',
] as const;

/** 执行结果超时字段别名 */
const TIMED_OUT_KEYS = ['timedOut', 'timed_out', 'isTimedOut', 'didTimeout'] as const;

/** find 语义检索特征字段（根级 details 兼容识别，仅做透传） */
const FIND_DETAIL_KEYS = ['hits', 'passages', 'tau', 'τ'] as const;

/** 汇总根记录与常见嵌套容器（字符串 JSON 也展开，去重防重复读取） */
function collectDetailRecords(root: Record<string, unknown>): Record<string, unknown>[] {
  const records: Record<string, unknown>[] = [root];
  const seen = new Set<Record<string, unknown>>([root]);
  for (const key of NESTED_DETAIL_KEYS) {
    const nested = asRecordOrJson(root[key]);
    if (nested && !seen.has(nested)) {
      seen.add(nested);
      records.push(nested);
    }
  }
  return records;
}

/** 在根与嵌套容器中读取首个数字字段 */
function readFirstNumber(
  records: readonly Record<string, unknown>[],
  keys: readonly string[],
): number | undefined {
  for (const record of records) {
    for (const key of keys) {
      const parsed = readNumberLike(record[key]);
      if (parsed !== undefined) {
        return parsed;
      }
    }
  }
  return undefined;
}

/** 在根与嵌套容器中读取首个布尔字段 */
function readFirstBoolean(
  records: readonly Record<string, unknown>[],
  keys: readonly string[],
): boolean | undefined {
  for (const record of records) {
    for (const key of keys) {
      const parsed = readBooleanLike(record[key]);
      if (parsed !== undefined) {
        return parsed;
      }
    }
  }
  return undefined;
}

/** 判定是否合法影响等级 */
function isAccessLevel(value: unknown): value is ToolAccessLevel {
  return value === 'read' || value === 'write' || value === 'execute';
}

/** 统计文本行数（空串计 0 行） */
export function countRenderTextLines(text: string | undefined): number {
  if (!text) {
    return 0;
  }
  return text.split('\n').length;
}

/** 统计 unified diff 的增删行数（忽略文件头 ---/+++） */
function countDiffLines(diff: string | undefined): {
  additions: number;
  deletions: number;
} {
  let additions = 0;
  let deletions = 0;
  for (const line of diff ? diff.split('\n') : []) {
    if (line.startsWith('+') && !line.startsWith('+++')) {
      additions += 1;
    } else if (line.startsWith('-') && !line.startsWith('---')) {
      deletions += 1;
    }
  }
  return { additions, deletions };
}

/** UTF-8 字符串转 base64（浏览器与 Node 通用，避免依赖 Buffer） */
function encodeBase64(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let binary = '';
  for (const byte of bytes) {
    binary += String.fromCharCode(byte);
  }
  return btoa(binary);
}

/** base64 转 UTF-8 字符串（损坏返回 null） */
function decodeBase64(value: string): string | null {
  try {
    const binary = atob(value);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) {
      bytes[i] = binary.charCodeAt(i);
    }
    return new TextDecoder().decode(bytes);
  } catch {
    return null;
  }
}

/** 从 details.changes 的单项归一化为渲染描述（无法解析返回 null） */
function toRenderChange(item: unknown): ToolRenderChange | null {
  const record = asRecord(item);
  if (!record) {
    return null;
  }
  // 已是渲染描述（编码后再解码的载荷）：直接按已有字段回落
  const directPath = readTrimmedString(record.path);
  if (directPath && record.args === undefined && record.inner === undefined) {
    const diff = readRawString(record.diff);
    const newStr = readRawString(record.newStr);
    const startLine = readFiniteNumber(record.startLine);
    return {
      path: directPath,
      additions: Math.max(0, Math.floor(readFiniteNumber(record.additions) ?? 0)),
      deletions: Math.max(0, Math.floor(readFiniteNumber(record.deletions) ?? 0)),
      ...(diff !== undefined ? { diff } : {}),
      ...(newStr !== undefined ? { newStr } : {}),
      ...(record.isNew === true ? { isNew: true } : {}),
      ...(startLine !== undefined && startLine > 0
        ? { startLine: Math.floor(startLine) }
        : {}),
    };
  }
  const args = asRecord(record.args);
  const inner = asRecord(record.inner);
  const path =
    readTrimmedString(args?.path) ??
    readTrimmedString(inner?.path) ??
    readTrimmedString(inner?.resolvedPath);
  if (!path) {
    return null;
  }
  const diff = readTrimmedString(inner?.diff);
  // write 形态：有 content 且无 diff（新建文件）
  if (record.tool === 'write' || (diff === undefined && args?.content !== undefined)) {
    const content = readRawString(args?.content) ?? '';
    return {
      path,
      additions: countRenderTextLines(content),
      deletions: 0,
      newStr: content,
      isNew: true,
    };
  }
  if (diff === undefined) {
    return null;
  }
  const stats = countDiffLines(diff);
  const firstChangedLine = readFiniteNumber(inner?.firstChangedLine);
  return {
    path,
    additions: stats.additions,
    deletions: stats.deletions,
    diff,
    ...(firstChangedLine !== undefined && firstChangedLine > 0
      ? { startLine: Math.floor(firstChangedLine) }
      : {}),
  };
}

/** 汇总 perFileResults 中的跨 worktree 提示（去重保序） */
function collectCheckoutNotices(perFileResults: unknown): string[] {
  if (!Array.isArray(perFileResults)) {
    return [];
  }
  const out: string[] = [];
  for (const item of perFileResults) {
    const record = asRecord(item);
    const notice = readTrimmedString(record?.checkoutNotice);
    if (notice && !out.includes(notice)) {
      out.push(notice);
    }
  }
  return out;
}

/**
 * 从根与嵌套容器读取首个可解析诊断载荷。
 * @param records 根与嵌套记录
 * @returns 归一化诊断列表；无有效诊断时返回空数组
 */
function pickToolDiagnostics(
  records: readonly Record<string, unknown>[],
): ToolDiagnostic[] {
  // info 显式 diagnostics 字段优先（read/write/edit 的内核回注形态）
  for (const record of records) {
    if (record.diagnostics !== undefined) {
      const diagnostics = normalizeToolDiagnostics(record.diagnostics);
      if (diagnostics.length > 0) {
        return diagnostics;
      }
    }
  }
  // info 兼容 writethrough/lsp 的 { messages, summary, errored } 形态
  for (const record of records) {
    const looksLikeDiagnostics =
      Array.isArray(record.messages) &&
      (record.summary !== undefined ||
        record.errored !== undefined ||
        record.server !== undefined);
    if (looksLikeDiagnostics) {
      const diagnostics = normalizeToolDiagnostics(record.messages);
      if (diagnostics.length > 0) {
        return diagnostics;
      }
    }
  }
  return [];
}

/**
 * 提取 find 语义检索原始细节：显式 find 容器优先，其次带 find 特征字段的根/嵌套记录。
 * 此处只透传原始载荷，具体字段解析与展示裁剪由渲染层纯函数负责。
 * @param record 根记录
 * @param records 根与嵌套记录
 * @returns 原始 find 细节；缺失返回 undefined
 */
function pickFindDetails(
  record: Record<string, unknown>,
  records: readonly Record<string, unknown>[],
): unknown {
  const explicit = asRecordOrJson(record.find);
  if (explicit) {
    return explicit;
  }
  for (const item of records) {
    if (FIND_DETAIL_KEYS.some((key) => item[key] !== undefined)) {
      return item;
    }
  }
  return undefined;
}

/**
 * 提取 read 结果警告细节：只认 resolvedPath/suffixResolution/truncation/notes 等 read 专属字段。
 * 通用 details（如 readFile 的 path/content/totalLines）不触发，避免误报。
 * @param record 根记录
 * @returns read 警告细节；无 read 专属字段时返回 undefined
 */
function pickReadDetails(record: Record<string, unknown>): ToolReadDetails | undefined {
  // info 已归一化形态（renderDetails.read）需保持幂等：优先读取嵌套 read 容器
  const nestedRead = asRecordOrJson(record.read);
  const source = nestedRead ?? record;
  const truncation = asRecordOrJson(source.truncation);
  const meta = asRecordOrJson(record.meta);
  const metaTruncation = asRecordOrJson(meta?.truncation);
  const resolvedPath = readTrimmedString(source.resolvedPath);
  const suffixRecord = asRecordOrJson(source.suffixResolution);
  const notes = readStringArray(source.notes);
  // info read 专属标识：grep/find 也可能带根级 truncation，需 kind 佐证才认作 read
  const readKind = source.kind === 'file' || source.kind === 'url';
  // info 仅 read 专属字段或显式 read 容器触发；bash/fetch 的 meta.truncation/notes 不得误判
  if (
    !nestedRead &&
    !resolvedPath &&
    !suffixRecord &&
    !(truncation !== undefined && readKind)
  ) {
    return undefined;
  }
  const out: ToolReadDetails = {};
  if (resolvedPath) {
    out.resolvedPath = resolvedPath;
  }
  const suffixFrom = readTrimmedString(suffixRecord?.from);
  const suffixTo = readTrimmedString(suffixRecord?.to);
  if (suffixFrom && suffixTo) {
    out.suffixResolution = { from: suffixFrom, to: suffixTo };
  }
  // info truncated：嵌套截断统计优先，其次回落已归一化扁平字段
  if (truncation) {
    out.truncated = truncation.truncated === true;
  } else if (source.truncated === true) {
    out.truncated = true;
  }
  // info 截断维度可从根级、已归一化字段或 meta.truncation 回落（内核两种形态并存）
  const truncatedBy =
    readTrimmedString(truncation?.truncatedBy) ??
    readTrimmedString(source.truncatedBy) ??
    readTrimmedString(metaTruncation?.truncatedBy);
  if (isTruncatedBy(truncatedBy)) {
    out.truncatedBy = truncatedBy;
  }
  if (truncation?.firstLineExceedsLimit === true || source.firstLineExceedsLimit === true) {
    out.firstLineExceedsLimit = true;
  }
  const elidedLines =
    readFiniteNumber(truncation?.elidedLines) ?? readFiniteNumber(source.elidedLines);
  if (elidedLines !== undefined) {
    out.elidedLines = elidedLines;
  }
  const elidedBytes =
    readFiniteNumber(truncation?.elidedBytes) ?? readFiniteNumber(source.elidedBytes);
  if (elidedBytes !== undefined) {
    out.elidedBytes = elidedBytes;
  }
  const totalLines =
    readFiniteNumber(truncation?.totalLines) ??
    readFiniteNumber(metaTruncation?.totalLines) ??
    readFiniteNumber(source.totalLines);
  if (totalLines !== undefined) {
    out.totalLines = totalLines;
  }
  const outputLines =
    readFiniteNumber(truncation?.outputLines) ??
    readFiniteNumber(metaTruncation?.outputLines) ??
    readFiniteNumber(source.outputLines);
  if (outputLines !== undefined) {
    out.outputLines = outputLines;
  }
  const totalBytes =
    readFiniteNumber(truncation?.totalBytes) ??
    readFiniteNumber(metaTruncation?.totalBytes) ??
    readFiniteNumber(source.totalBytes);
  if (totalBytes !== undefined) {
    out.totalBytes = totalBytes;
  }
  const outputBytes =
    readFiniteNumber(truncation?.outputBytes) ??
    readFiniteNumber(metaTruncation?.outputBytes) ??
    readFiniteNumber(source.outputBytes);
  if (outputBytes !== undefined) {
    out.outputBytes = outputBytes;
  }
  const nextOffset =
    readFiniteNumber(metaTruncation?.nextOffset) ?? readFiniteNumber(source.nextOffset);
  if (nextOffset !== undefined) {
    out.nextOffset = nextOffset;
  }
  if (notes.length > 0) {
    out.notes = notes;
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

/**
 * 归一化内核 details 为渲染细节。
 * @param details 内核 details 原始记录
 * @returns 渲染细节；无任何可渲染字段时返回 null
 */
export function normalizeToolRenderDetails(details: unknown): ToolRenderDetails | null {
  const record = asRecordOrJson(details);
  if (!record) {
    return null;
  }
  // info 执行结果字段兼容字符串数字/布尔、嵌套 meta/metadata 与字符串 JSON 载荷
  const records = collectDetailRecords(record);
  const notice = readTrimmedString(record.notice);
  const directCheckout = readTrimmedString(record.checkoutNotice);
  const perFileCheckout = collectCheckoutNotices(record.perFileResults);
  const checkoutNotices = [
    ...(directCheckout ? [directCheckout] : []),
    ...perFileCheckout.filter((item) => item !== directCheckout),
  ];
  const access = isAccessLevel(record.access) ? record.access : undefined;
  const changes = Array.isArray(record.changes)
    ? record.changes
        .map((item) => toRenderChange(item))
        .filter((item): item is ToolRenderChange => item !== null)
    : [];
  const exitCode = readFirstNumber(records, EXIT_CODE_KEYS);
  const rawDurationMs = readFirstNumber(records, DURATION_MS_KEYS);
  // info 负耗时视为脏数据丢弃；0 为合法值
  const durationMs =
    rawDurationMs !== undefined && rawDurationMs >= 0 ? rawDurationMs : undefined;
  // info 超时仅在为 true 时记录，false 不产生字段
  const timedOut = readFirstBoolean(records, TIMED_OUT_KEYS) === true;
  // info read/write/edit 结果诊断：存在才透传，缺失不补造
  const diagnostics = pickToolDiagnostics(records);
  // info find 语义检索原始细节：存在才透传，渲染层负责解析真实字段
  const find = pickFindDetails(record, records);
  // info read 结果警告细节：仅 read 专属字段存在才透传
  const read = pickReadDetails(record);
  const normalized: ToolRenderDetails = {
    ...(notice ? { notice } : {}),
    ...(checkoutNotices.length > 0
      ? { checkoutNotice: checkoutNotices.join('\n') }
      : {}),
    ...(access ? { access } : {}),
    ...(changes.length > 0 ? { changes } : {}),
    ...(exitCode !== undefined ? { exitCode } : {}),
    ...(durationMs !== undefined ? { durationMs } : {}),
    ...(timedOut ? { timedOut: true } : {}),
    ...(diagnostics.length > 0 ? { diagnostics } : {}),
    ...(find !== undefined ? { find } : {}),
    ...(read !== undefined ? { read } : {}),
  };
  return Object.keys(normalized).length > 0 ? normalized : null;
}

/**
 * 按 read 工具语义归一化渲染细节：read 工具缺 kind 时补 file，
 * 避免根级 truncation 因缺少 kind 被误判成普通工具而丢失警告行。
 * @param details 内核 details 原始记录
 * @returns read 语义下的渲染细节
 */
export function normalizeReadToolRenderDetails(details: unknown): ToolRenderDetails | null {
  const record = asRecordOrJson(details);
  if (!record) {
    return null;
  }
  if (record.kind === 'file' || record.kind === 'url') {
    return normalizeToolRenderDetails(record);
  }
  return normalizeToolRenderDetails({ ...record, kind: 'file' });
}

/**
 * 编码渲染细节为结果文本尾注；无字段返回空串。
 * @param details 渲染细节
 * @returns 尾注文本（含前后换行）
 */
export function encodeToolRenderDetailsMarker(details: ToolRenderDetails): string {
  if (Object.keys(details).length === 0) {
    return '';
  }
  const payload = encodeBase64(JSON.stringify(details));
  return `\n${TOOL_RENDER_DETAILS_MARKER_PREFIX}${payload}${TOOL_RENDER_DETAILS_MARKER_SUFFIX}`;
}

/**
 * 把内核 details 归一化并追加为结果文本尾注。
 * @param text 结果文本
 * @param rawDetails 内核 details 原始记录
 * @returns 追加尾注后的文本；无字段时原样返回
 */
export function withToolRenderDetails(text: string, rawDetails: unknown): string {
  const details = normalizeToolRenderDetails(rawDetails);
  if (!details) {
    return text;
  }
  return `${text}${encodeToolRenderDetailsMarker(details)}`;
}

/**
 * 去除结果文本中的渲染细节尾注。
 * @param text 结果文本
 * @returns 去除尾注后的文本
 */
export function stripToolRenderDetailsMarker(text: string): string {
  if (!text.includes(TOOL_RENDER_DETAILS_MARKER_PREFIX)) {
    return text;
  }
  return text.replace(new RegExp(`\\n?${TOOL_RENDER_DETAILS_MARKER_RE.source}`, 'g'), '');
}

/**
 * 从结果文本解码渲染细节。
 * @param text 结果文本
 * @returns 渲染细节；无尾注或损坏返回 null
 */
export function readToolRenderDetails(
  text: string | null | undefined,
): ToolRenderDetails | null {
  if (!text || !text.includes(TOOL_RENDER_DETAILS_MARKER_PREFIX)) {
    return null;
  }
  TOOL_RENDER_DETAILS_MARKER_RE.lastIndex = 0;
  const match = TOOL_RENDER_DETAILS_MARKER_RE.exec(text);
  if (!match || !match[1]) {
    return null;
  }
  const json = decodeBase64(match[1]);
  if (!json) {
    return null;
  }
  try {
    const parsed: unknown = JSON.parse(json);
    return normalizeToolRenderDetails(parsed);
  } catch {
    return null;
  }
}
