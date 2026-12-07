/**
 * commitDiffStatCore — diff 文件切分与统计纯核心（洋葱圈 Core 层）
 * ：按 `diff --git` 文件头切分统一 diff，提取文件路径、累计增删行数，
 * 并从改动路径推断 scope 候选；供大 diff map-reduce 与两段式分类共同复用。
 * 所有文本处理保持原始 Unicode，不对路径或内容做二次编码改写。
 */

/** 单个文件 diff 片段 */
export interface CommitDiffFileSegment {
  /** 仓库相对路径；空串表示前言或无可识别文件头 */
  path: string;
  /** 该文件的 diff 文本 */
  text: string;
}

/** 单个文件改动统计 */
export interface CommitDiffStat {
  /** 仓库相对路径 */
  path: string;
  /** 新增行数 */
  added: number;
  /** 删除行数 */
  removed: number;
}

/** scope 禁用段（过于宽泛，不能作为 scope） */
const FORBIDDEN_SCOPES = new Set([
  'src',
  'lib',
  'include',
  'tests',
  'test',
  'benches',
  'examples',
  'docs',
  'app',
  'main',
  'renderer',
  'packages',
  'entire',
  'all',
  'misc',
]);

/** 从单个文件 diff 文本提取路径（优先 +++ b/，回退 diff --git 头） */
function extractFilePath(segmentText: string): string {
  const plus = /^\+\+\+ b\/(.+)$/m.exec(segmentText);
  if (plus && plus[1] !== '/dev/null') {
    return plus[1].trim();
  }
  const header = /^diff --git a\/(.+?) b\//m.exec(segmentText);
  return header ? header[1].trim() : '';
}

/** 按 `diff --git` 文件头切分文件片段（保留首个文件头前的前言） */
export function splitDiffFileSegments(diffText: string): CommitDiffFileSegment[] {
  const headerRe = /^diff --git /gm;
  const starts: number[] = [];
  let match: RegExpExecArray | null = headerRe.exec(diffText);
  while (match !== null) {
    starts.push(match.index);
    headerRe.lastIndex = match.index + 1;
    match = headerRe.exec(diffText);
  }
  if (starts.length === 0) {
    const text = diffText.trim();
    return text.length > 0 ? [{ path: '', text }] : [];
  }
  const segments: CommitDiffFileSegment[] = [];
  const preamble = diffText.slice(0, starts[0]).trim();
  if (preamble.length > 0) {
    segments.push({ path: '', text: preamble });
  }
  for (let index = 0; index < starts.length; index += 1) {
    const start = starts[index];
    const end = index + 1 < starts.length ? starts[index + 1] : diffText.length;
    const text = diffText.slice(start, end).trim();
    segments.push({ path: extractFilePath(text), text });
  }
  return segments;
}

/** 统计每个文件的增删行数（忽略文件头 +++/---） */
export function buildDiffStat(diffText: string): CommitDiffStat[] {
  return splitDiffFileSegments(diffText)
    .filter((segment) => segment.path.length > 0)
    .map((segment) => {
      let added = 0;
      let removed = 0;
      for (const line of segment.text.split('\n')) {
        if (line.startsWith('+') && !line.startsWith('+++')) {
          added += 1;
        } else if (line.startsWith('-') && !line.startsWith('---')) {
          removed += 1;
        }
      }
      return { path: segment.path, added, removed };
    });
}

/** 将统计结果格式化为提示词文本 */
export function formatDiffStat(stat: readonly CommitDiffStat[]): string {
  if (stat.length === 0) {
    return '(no file stat available)';
  }
  return stat.map((item) => `- ${item.path} (+${item.added}/-${item.removed})`).join('\n');
}

/** 归一化 scope：小写、合法字符、最多两段且非宽泛段（非法返回空串） */
function sanitizeScope(raw: string): string {
  const cleaned = raw.trim().toLowerCase().replace(/[^a-z0-9._/-]+/g, '-');
  const segments = cleaned.split('/').filter((segment) => segment.length > 0).slice(0, 2);
  if (segments.length === 0) {
    return '';
  }
  const joined = segments.join('/');
  const last = segments[segments.length - 1];
  if (FORBIDDEN_SCOPES.has(last) || joined.length > 30) {
    return '';
  }
  return joined;
}

/** 从改动路径推断 scope 候选（取文件名上一级目录，按出现频次排序） */
export function collectScopeCandidates(paths: readonly string[], limit = 6): string[] {
  const counts = new Map<string, number>();
  for (const path of paths) {
    const segments = path.split('/').filter((segment) => segment.length > 0);
    if (segments.length < 2) {
      continue;
    }
    const candidate = sanitizeScope(segments[segments.length - 2]);
    if (candidate.length === 0) {
      continue;
    }
    counts.set(candidate, (counts.get(candidate) ?? 0) + 1);
  }
  return [...counts.entries()]
    .sort((left, right) => right[1] - left[1] || left[0].localeCompare(right[0]))
    .slice(0, Math.max(0, limit))
    .map(([candidate]) => candidate);
}
