/**
 * ideToolResultDetails — IDE 代理结果的 details 结构化读取与模型可见提示。
 *
 * 代理层此前只消费 glob.fileCount，read/grep/batch 的截断与分页元数据全部丢失，
 * 模型只能靠正则猜 worker 文本。本模块把 details 中的截断/翻页/二进制命中/缺失路径
 * 转成明确提示，避免静默丢失元数据。渲染细节（notice/checkoutNotice/access/changes）
 * 不放这里：由执行层登记旁路通道，模型文本保持干净。
 */

/** details 宽泛记录 */
type DetailsRecord = Record<string, unknown>;

/** 读取对象（非对象返回 undefined） */
function asRecord(value: unknown): DetailsRecord | undefined {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as DetailsRecord)
    : undefined;
}

/** 读取有限数值 */
function readNumber(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

/** 读取非空字符串 */
function readString(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() !== '' ? value.trim() : undefined;
}

/** 读取字符串数组（过滤非字符串/空值，限制条数） */
function readStringList(value: unknown, maxItems = 5): string[] {
  if (!Array.isArray(value)) {
    return [];
  }
  const out: string[] = [];
  for (const item of value) {
    const text = readString(item);
    if (text) {
      out.push(text);
      if (out.length >= maxItems) {
        break;
      }
    }
  }
  return out;
}

/** read 截断元数据（details.truncation 或 details.meta.truncation） */
interface ReadTruncation {
  truncated?: boolean;
  truncatedBy?: string;
  totalLines?: number;
  outputLines?: number;
  nextOffset?: number;
}

/** 解析 read 截断：直接字段与 meta.truncation 双形态兼容 */
function readReadTruncation(details: DetailsRecord): ReadTruncation {
  const direct = asRecord(details.truncation);
  const meta = asRecord(details.meta);
  const metaTruncation = asRecord(meta?.truncation);
  const merged = { ...(metaTruncation ?? {}), ...(direct ?? {}) };
  return {
    truncated: merged.truncated === true,
    truncatedBy: readString(merged.truncatedBy),
    totalLines: readNumber(merged.totalLines),
    outputLines: readNumber(merged.outputLines),
    nextOffset:
      readNumber(merged.nextOffset) ??
      readNumber(metaTruncation?.nextOffset) ??
      readNumber(details.nextOffset),
  };
}

/** 构建 read 截断尾注 */
function buildReadSuffix(details: DetailsRecord): string {
  const truncation = readReadTruncation(details);
  if (!truncation.truncated) {
    return '';
  }
  const parts: string[] = ['read truncated'];
  if (truncation.truncatedBy) {
    parts.push(`by ${truncation.truncatedBy}`);
  }
  if (truncation.totalLines !== undefined) {
    parts.push(`${truncation.totalLines} lines total`);
  }
  const nextOffset =
    truncation.nextOffset ??
    (truncation.outputLines !== undefined ? truncation.outputLines + 1 : undefined);
  if (nextOffset !== undefined) {
    parts.push(`continue with :${nextOffset}-`);
  }
  return `[${parts.join('; ')}]`;
}

/** 构建 grep 截断/翻页/命中清单尾注 */
function buildGrepSuffix(details: DetailsRecord): string {
  const parts: string[] = [];
  if (details.fileLimitReached === true || details.truncated === true) {
    parts.push('grep truncated; narrow the scope or page further');
  } else if (details.perFileLimitReached === true) {
    parts.push('grep per-file limit reached');
  }
  const nextSkip = readNumber(details.nextSkip);
  if (nextSkip !== undefined && nextSkip > 0) {
    parts.push(`continue with skip=${nextSkip}`);
  }
  const binaryMatches = readStringList(details.binaryMatches);
  if (binaryMatches.length > 0) {
    parts.push(`binary matches: ${binaryMatches.join(', ')}`);
  }
  const missingPaths = readStringList(details.missingPaths);
  if (missingPaths.length > 0) {
    parts.push(`missing paths: ${missingPaths.join(', ')}`);
  }
  return parts.length > 0 ? `[${parts.join('; ')}]` : '';
}

/** 构建 glob 结果尾注（保留既有格式，补 resultLimitReached） */
function buildGlobSuffix(details: DetailsRecord): string {
  const fileCount = readNumber(details.fileCount);
  if (fileCount === undefined) {
    return '';
  }
  const truncated = details.truncated === true || details.resultLimitReached === true;
  return `[glob: ${fileCount} files${truncated ? ', truncated' : ''}]`;
}

/** 读取结构化运行轨迹（仅识别本仓 trace 形状，忽略未知/原生完整 trace） */
function readShellRunTrace(
  details: DetailsRecord,
): { movedCwd?: { from: string; to: string }; errexit: boolean; signal?: string } | undefined {
  const trace = asRecord(details.trace);
  const exited = asRecord(trace?.exited);
  if (!trace || !exited) {
    return undefined;
  }
  const moved = asRecord(trace.movedCwd);
  const from = readString(moved?.from);
  const to = readString(moved?.to);
  const signal = exited.by === 'signal' ? readString(exited.signal) : undefined;
  return {
    ...(from && to ? { movedCwd: { from, to } } : {}),
    errexit: trace.errexit === true,
    ...(signal ? { signal } : {}),
  };
}

/** 构建 bash 超时/退出码/运行轨迹尾注 */
function buildBashSuffix(details: DetailsRecord): string {
  const parts: string[] = [];
  const exitCode = readNumber(details.exitCode);
  if (exitCode !== undefined && exitCode !== 0) {
    parts.push(`exit code ${exitCode}`);
  }
  if (details.timedOut === true) {
    parts.push('timed out');
  }
  // info 结构化 trace：目录切换、errexit 命中与信号终止是模型需要的会话状态
  const trace = readShellRunTrace(details);
  if (trace?.movedCwd) {
    parts.push(`cwd moved ${trace.movedCwd.from} -> ${trace.movedCwd.to}`);
  }
  if (trace?.errexit) {
    parts.push('set -e ended the run');
  }
  if (trace?.signal && details.timedOut !== true) {
    parts.push(`ended by signal ${trace.signal}`);
  }
  return parts.length > 0 ? `[bash: ${parts.join('; ')}]` : '';
}

/**
 * 按工具构造 details 尾注（无可用元数据返回空串）。
 * @param tool IDE 工具名
 * @param details 原始 details
 * @returns 模型可见尾注
 */
export function buildIdeToolDetailsSuffix(tool: string, details: unknown): string {
  const record = asRecord(details);
  if (!record) {
    return '';
  }
  if (tool === 'read') {
    return buildReadSuffix(record);
  }
  if (tool === 'grep') {
    return buildGrepSuffix(record);
  }
  if (tool === 'glob') {
    return buildGlobSuffix(record);
  }
  if (tool === 'bash') {
    return buildBashSuffix(record);
  }
  return '';
}

/**
 * 把 details 提示追加到模型可见文本（已含同段提示时不重复追加）。
 * 渲染细节不在此处编码，模型文本只保留截断/翻页等模型可读信息。
 * @param text 原始文本
 * @param tool 工具名
 * @param details 原始 details
 * @returns 追加提示后的文本
 */
export function appendIdeToolDetailsSuffix(
  text: string,
  tool: string,
  details: unknown,
): string {
  const suffix = buildIdeToolDetailsSuffix(tool, details);
  if (!suffix) {
    return text;
  }
  // info 防重：worker 文本已含同段标记时不重复追加
  const marker = suffix.slice(0, Math.min(12, suffix.length));
  if (text.includes(marker)) {
    return text;
  }
  return text ? `${text}\n${suffix}` : suffix;
}
