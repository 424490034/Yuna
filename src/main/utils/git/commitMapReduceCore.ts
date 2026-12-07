/**
 * commitMapReduceCore — 大 diff 分块 map 阶段纯核心（洋葱圈 Core 层）
 * ：将超长工作区 diff 按文件边界聚合成有界块，构建 map 提示词并解析逐文件观测，
 * 替代对超长 diff 的固定截断；切片按 Unicode 码点处理，emoji/CJK 不会被切成半字符。
 * 观测只记录 diff 中真实可见的改动，分类与摘要交由下游 reduce 阶段完成。
 */

import { splitDiffFileSegments, type CommitDiffFileSegment } from './commitDiffStatCore';

/** 触发 map-reduce 的 diff 码点阈值（超过即分块而非截断） */
export const COMMIT_MAP_REDUCE_THRESHOLD_CHARS = 12_000;

/** 单块 diff 的码点上限（块间按文件边界聚合） */
export const COMMIT_MAP_CHUNK_MAX_CHARS = 8_000;

/** 最多保留的 map 块数（超出合并尾部并截断，避免调用风暴） */
export const COMMIT_MAP_MAX_CHUNKS = 8;

/** map 阶段 system 提示词（只提取事实观测，不做分类） */
export const COMMIT_MAP_SYSTEM = [
  '你是资深代码分析员，负责从一批文件 diff 中提取有据可循的事实观测。',
  '只描述 diff 中真实可见的改动，不猜测意图、不补充背景、不下类型或 scope 结论。',
  '只输出观测列表，不要任何解释或提交信息。',
].join('\n');

/** 单个 diff 分块 */
export interface CommitDiffChunk {
  /** 块序号（从 0 开始） */
  index: number;
  /** 块内涉及的仓库相对路径 */
  filePaths: string[];
  /** 块内 diff 文本 */
  text: string;
}

/** 逐文件观测分组 */
export interface CommitObservationGroup {
  /** 文件路径；空串表示无明确归属 */
  path: string;
  /** 观测列表 */
  observations: string[];
}

/** 判定 diff 是否超过 map-reduce 阈值（按码点计） */
export function shouldMapReduceDiff(diffText: string): boolean {
  return Array.from(diffText).length > COMMIT_MAP_REDUCE_THRESHOLD_CHARS;
}

/** 去重并保持首次出现顺序 */
function unique(values: readonly string[]): string[] {
  return [...new Set(values.filter((value) => value.length > 0))];
}

/** 单片段超过块上限时按码点再切分 */
function splitOversizedSegment(
  segment: CommitDiffFileSegment,
  maxChunkChars: number,
): CommitDiffFileSegment[] {
  const points = Array.from(segment.text);
  if (points.length <= maxChunkChars) {
    return [segment];
  }
  const parts: CommitDiffFileSegment[] = [];
  for (let start = 0; start < points.length; start += maxChunkChars) {
    parts.push({ path: segment.path, text: points.slice(start, start + maxChunkChars).join('') });
  }
  return parts;
}

/** 按码点截断文本（超出追加省略标记） */
function truncateCodePoints(text: string, max: number): string {
  const points = Array.from(text);
  return points.length <= max ? text : `${points.slice(0, max).join('')}…`;
}

/** 合并超出上限的尾部块，控制 map 调用次数 */
function mergeOverflowChunks(
  chunks: CommitDiffChunk[],
  maxChunks: number,
  maxChunkChars: number,
): CommitDiffChunk[] {
  const head = chunks.slice(0, maxChunks - 1);
  const tail = chunks.slice(maxChunks - 1);
  const merged: CommitDiffChunk = {
    index: maxChunks - 1,
    filePaths: unique(tail.flatMap((chunk) => chunk.filePaths)),
    text: truncateCodePoints(tail.map((chunk) => chunk.text).join('\n'), maxChunkChars * 2),
  };
  return [...head, merged];
}

/** 将 diff 按文件边界聚合并切成有界块 */
export function splitDiffIntoChunks(
  diffText: string,
  options?: { maxChunkChars?: number; maxChunks?: number },
): CommitDiffChunk[] {
  const maxChunkChars = Math.max(1, options?.maxChunkChars ?? COMMIT_MAP_CHUNK_MAX_CHARS);
  const maxChunks = Math.max(1, options?.maxChunks ?? COMMIT_MAP_MAX_CHUNKS);
  const segments = splitDiffFileSegments(diffText).flatMap((segment) =>
    splitOversizedSegment(segment, maxChunkChars),
  );
  const chunks: CommitDiffChunk[] = [];
  let buffer: CommitDiffFileSegment[] = [];
  let bufferLength = 0;
  const flush = (): void => {
    if (buffer.length === 0) {
      return;
    }
    chunks.push({
      index: chunks.length,
      filePaths: unique(buffer.map((segment) => segment.path)),
      text: buffer.map((segment) => segment.text).join('\n'),
    });
    buffer = [];
    bufferLength = 0;
  };
  for (const segment of segments) {
    const length = Array.from(segment.text).length;
    if (bufferLength > 0 && bufferLength + length > maxChunkChars) {
      flush();
    }
    buffer.push(segment);
    bufferLength += length;
  }
  flush();
  if (chunks.length === 0) {
    chunks.push({ index: 0, filePaths: [], text: '' });
  }
  if (chunks.length > maxChunks) {
    return mergeOverflowChunks(chunks, maxChunks, maxChunkChars);
  }
  return chunks;
}

/** 构建单块 map 提示词（逐文件提取观测） */
export function buildMapPrompt(chunk: CommitDiffChunk): string {
  return [
    '<role>资深代码分析员，从一批文件 diff 中提取有据可循的事实观测。</role>',
    '<instructions>',
    '1. 只依据 <files> 中每个文件 diff 的真实改动，不猜测意图或背景。',
    '2. 每个文件给出 0-5 条观测：过去式动词 + 具体对象 + 可选目的，每条 ≤100 字符。',
    '3. 覆盖行为/逻辑、API、错误处理、性能、安全等有意义的改动。',
    '4. 忽略导入顺序、空白、格式化、纯注释与调试语句。',
    '5. 为每个文件输出一个 `# ` 标题（路径原样），无观测时只保留标题。',
    '6. 只输出观测列表，不要类型、scope、changelog 或提交信息。',
    '</instructions>',
    '<output_format>',
    '# <path>',
    '- observation',
    '</output_format>',
    '<files>',
    chunk.text,
    '</files>',
  ].join('\n');
}

/** 解析 map 响应为逐文件观测（容忍无标题的无归属观测） */
export function parseMapObservations(text: string): CommitObservationGroup[] {
  const groups: CommitObservationGroup[] = [];
  let current: CommitObservationGroup | null = null;
  for (const raw of text.split('\n')) {
    const line = raw.trim();
    if (line.length === 0) {
      continue;
    }
    const header = /^#+\s*(.+)$/.exec(line);
    if (header) {
      current = { path: header[1].trim(), observations: [] };
      groups.push(current);
      continue;
    }
    const bullet = /^[-*]\s+(.+)$/.exec(line);
    if (!bullet) {
      continue;
    }
    const observation = bullet[1].trim();
    if (observation.length === 0) {
      continue;
    }
    if (!current) {
      current = { path: '', observations: [] };
      groups.push(current);
    }
    current.observations.push(observation);
  }
  return groups;
}

/** 将逐文件观测格式化为 reduce 提示词文本 */
export function formatObservationGroups(groups: readonly CommitObservationGroup[]): string {
  const blocks = groups
    .filter((group) => group.path.length > 0 || group.observations.length > 0)
    .map((group) => {
      const header = group.path.length > 0 ? `# ${group.path}` : '# (unattributed)';
      const bullets = group.observations.map((observation) => `- ${observation}`).join('\n');
      return bullets.length > 0 ? `${header}\n${bullets}` : header;
    });
  return blocks.join('\n');
}
