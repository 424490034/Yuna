// info 视图破坏条目位置索引：持久化 compaction/branch/reset/budget/model_usage 等条目的行起始字节偏移
// info 分页早停据索引判断页尾之后是否仍有破坏条目，命中后不再对剩余字节做标记扫描
import * as fs from 'node:fs/promises';
import * as path from 'node:path';

// info 索引落盘 schema 版本（格式变化时拒绝旧索引并重建）
export const VIEW_BREAK_INDEX_VERSION = 1;

// info 视图破坏类 kind 的原始值标记（与既有早停扫描同源；行内出现即视为破坏条目）
export const VIEW_BREAKING_MARKERS: readonly string[] = [
  '"compaction"',
  '"branch_summary"',
  '"reset_boundary"',
  '"budget_trim"',
  '"model_usage"',
];

// info 标记扫描重叠长度（覆盖跨 chunk 断裂的标记）
export const VIEW_BREAKING_SCAN_OVERLAP =
  VIEW_BREAKING_MARKERS.reduce((max, marker) => Math.max(max, marker.length), 0) - 1;

// info 启用索引的最小文件体积（小文件沿用既有扫描，避免无谓落盘）
export const VIEW_BREAK_INDEX_MIN_BYTES = 1024;

// info 索引文件后缀（与会话文件同目录，随会话目录清理）
const VIEW_BREAK_INDEX_SUFFIX = '.viewbreak.json';

// info 索引落盘结构
export interface ViewBreakIndexRecord {
  // info 索引 schema 版本
  version: number;
  // info 已覆盖的完整行字节数（最后一个换行之后）
  coveredSize: number;
  // info 构建时文件修改时间（毫秒）
  updatedAt: number;
  // info 破坏条目行起始字节偏移（升序）
  offsets: number[];
}

// info 索引命中提示（供分页早停判断页尾之后是否仍有破坏条目）
export interface ViewBreakIndexHint {
  // info 最大破坏条目偏移；无破坏条目时为 -1
  maxOffset: number;
  // info 索引覆盖的文件体积（用于读取期间并发写校验）
  size: number;
  // info 索引覆盖的文件修改时间（用于读取期间并发写校验）
  updatedAt: number;
}

// info 索引诊断计数
export interface ViewBreakIndexStats {
  // info 重建次数
  builds: number;
  // info 精确命中次数
  hits: number;
}

// info 重建计数
let indexBuildCount = 0;

// info 命中计数
let indexHitCount = 0;

// info 读取索引诊断计数
export function readViewBreakIndexStats(): ViewBreakIndexStats {
  return { builds: indexBuildCount, hits: indexHitCount };
}

// info 重置索引诊断计数（测试/诊断用）
export function resetViewBreakIndexStats(): void {
  indexBuildCount = 0;
  indexHitCount = 0;
}

// info 解析索引文件绝对路径（与会话文件同目录）
export function resolveViewBreakIndexPath(file: string): string {
  return `${path.resolve(file)}${VIEW_BREAK_INDEX_SUFFIX}`;
}

// info 行内是否含视图破坏标记
function lineHasViewBreak(line: string): boolean {
  return VIEW_BREAKING_MARKERS.some((marker) => line.includes(marker));
}

/**
 * 扫描缓冲区中的视图破坏条目行偏移。
 * 跳过首行 header（标题等元数据不参与视图破坏判定），仅覆盖完整行；
 * 行首偏移与分页流式消耗的字节口径一致。
 *
 * @param buffer 会话文件原始字节
 * @returns 破坏条目行起始偏移与已覆盖字节数
 */
export function scanViewBreakOffsets(buffer: Buffer): {
  // info 破坏条目行起始偏移（升序）
  offsets: number[];
  // info 已覆盖的完整行字节数
  coveredSize: number;
} {
  // info 破坏条目行起始偏移（升序）
  const offsets: number[] = [];
  // info 当前行起始字节位置
  let lineStart = 0;
  // info 首行 header 跳过标记记录
  let firstLine = true;
  for (let index = 0; index < buffer.length; index += 1) {
    if (buffer[index] !== 0x0a) continue;
    if (!firstLine) {
      const line = buffer.subarray(lineStart, index).toString('utf-8');
      if (lineHasViewBreak(line)) {
        offsets.push(lineStart);
      }
    }
    firstLine = false;
    lineStart = index + 1;
  }
  return { offsets, coveredSize: lineStart };
}

// info 校验落盘索引结构
function isValidIndexRecord(value: unknown): value is ViewBreakIndexRecord {
  if (typeof value !== 'object' || value === null) {
    return false;
  }
  const candidate = value as {
    version?: unknown;
    coveredSize?: unknown;
    updatedAt?: unknown;
    offsets?: unknown;
  };
  return (
    candidate.version === VIEW_BREAK_INDEX_VERSION
    && typeof candidate.coveredSize === 'number'
    && Number.isInteger(candidate.coveredSize)
    && candidate.coveredSize >= 0
    && typeof candidate.updatedAt === 'number'
    && Array.isArray(candidate.offsets)
    && candidate.offsets.every(
      (offset) => typeof offset === 'number' && Number.isInteger(offset) && offset >= 0,
    )
  );
}

/**
 * 读取已落盘的视图破坏索引（缺失/损坏返回 null）。
 * @param file 会话文件路径
 * @returns 校验通过的索引；不可用时为 null
 */
export async function readViewBreakIndex(file: string): Promise<ViewBreakIndexRecord | null> {
  try {
    const text = await fs.readFile(resolveViewBreakIndexPath(file), 'utf-8');
    const parsed: unknown = JSON.parse(text);
    return isValidIndexRecord(parsed) ? parsed : null;
  } catch {
    // info 索引缺失或损坏：交由上层回退既有扫描
    return null;
  }
}

// info 临时文件序号（并发重建时避免共用同一临时文件）
let persistSequence = 0;

// info 原子写索引（唯一临时文件 + 替换，避免半截索引被读到）
async function persistViewBreakIndex(file: string, record: ViewBreakIndexRecord): Promise<void> {
  const target = resolveViewBreakIndexPath(file);
  persistSequence += 1;
  const temp = `${target}.${process.pid}.${persistSequence}.tmp`;
  await fs.writeFile(temp, JSON.stringify(record), 'utf-8');
  await fs.rename(temp, target);
}

/**
 * 全量扫描会话文件并落盘索引。
 * 只在文件以换行结尾（无半写尾行）且读取期间体积稳定时落盘，否则返回 null 交由既有扫描。
 *
 * @param file 会话文件路径
 * @returns 新建的索引；文件不可用或不完整时为 null
 */
export async function rebuildViewBreakIndex(file: string): Promise<ViewBreakIndexRecord | null> {
  try {
    // info 读取前的文件基线
    const before = await fs.stat(file);
    // info 会话文件原始字节
    const buffer = await fs.readFile(file);
    // info 读取期间文件变化（并发追加/改写）不落盘，避免索引与文件错位
    if (buffer.length !== before.size) {
      return null;
    }
    // info 扫描出的破坏条目偏移与覆盖边界
    const scanned = scanViewBreakOffsets(buffer);
    // info 尾行未闭合：无法确定覆盖边界，回退既有扫描
    if (scanned.coveredSize !== buffer.length) {
      return null;
    }
    // info 待落盘索引
    const record: ViewBreakIndexRecord = {
      version: VIEW_BREAK_INDEX_VERSION,
      coveredSize: scanned.coveredSize,
      updatedAt: before.mtimeMs,
      offsets: scanned.offsets,
    };
    await persistViewBreakIndex(file, record);
    indexBuildCount += 1;
    return record;
  } catch {
    // info 文件不可读/落盘失败：上层回退既有扫描
    return null;
  }
}

// info 取索引最大破坏偏移（无破坏条目为 -1；不依赖落盘顺序）
function resolveMaxOffset(record: ViewBreakIndexRecord): number {
  return record.offsets.reduce((max, offset) => Math.max(max, offset), -1);
}

/**
 * 解析当前会话可用的视图破坏索引提示。
 * 索引精确命中（覆盖体积与修改时间一致）直接复用；缺失/损坏/过期则重建扫描；
 * 重建失败（半写尾行/读取失败）返回 null，由调用方回退既有标记扫描。
 *
 * @param file 会话文件路径
 * @returns 索引提示；不可用时为 null
 */
export async function resolveViewBreakIndexHint(file: string): Promise<ViewBreakIndexHint | null> {
  try {
    const stat = await fs.stat(file);
    // info 小文件不建索引，沿用既有扫描
    if (stat.size < VIEW_BREAK_INDEX_MIN_BYTES) {
      return null;
    }
    const record = await readViewBreakIndex(file);
    // info 偏移必须落在覆盖范围内，越界索引视为损坏并重建
    const recordMaxOffset = record ? resolveMaxOffset(record) : -1;
    if (
      record
      && recordMaxOffset < record.coveredSize
      && record.coveredSize === stat.size
      && record.updatedAt === stat.mtimeMs
    ) {
      indexHitCount += 1;
      return {
        maxOffset: recordMaxOffset,
        size: record.coveredSize,
        updatedAt: record.updatedAt,
      };
    }
    const rebuilt = await rebuildViewBreakIndex(file);
    if (!rebuilt) {
      return null;
    }
    return {
      maxOffset: resolveMaxOffset(rebuilt),
      size: rebuilt.coveredSize,
      updatedAt: rebuilt.updatedAt,
    };
  } catch {
    // info 文件缺失/不可读：交由分页读取统一容错
    return null;
  }
}
