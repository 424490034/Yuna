/**
 * reviewDiffCore — 代码审查 diff 解析纯核心（无 IO）。
 *
 * 负责解析统一 diff、按路径排除无关文件、统计增删行、
 * 计算建议审查代理数量并生成内联预览；不执行 git 命令。
 */

/** 参与审查的单个文件 diff */
export interface ReviewDiffFile {
  /** 工作区相对路径（正斜杠） */
  path: string;
  /** 新增行数 */
  linesAdded: number;
  /** 删除行数 */
  linesRemoved: number;
  /** 该文件的原始 diff 片段 */
  rawDiff: string;
}

/** 被排除的文件 */
export interface ExcludedReviewFile {
  /** 工作区相对路径 */
  path: string;
  /** 排除原因 */
  reason: string;
  /** 新增行数 */
  linesAdded: number;
  /** 删除行数 */
  linesRemoved: number;
}

/** 审查 diff 快照 */
export interface ReviewDiffSnapshot {
  /** 参与审查的文件 */
  files: ReviewDiffFile[];
  /** 被排除的文件 */
  excluded: ExcludedReviewFile[];
  /** 参与审查的新增行总数 */
  totalAdded: number;
  /** 参与审查的删除行总数 */
  totalRemoved: number;
  /** 原始完整 diff */
  rawDiff: string;
}

/** 内联 diff 字符上限（超过则不内联，仅给预览） */
export const REVIEW_INLINE_DIFF_CHAR_LIMIT = 50_000;

/** 内联 diff 文件数上限 */
export const REVIEW_INLINE_FILE_LIMIT = 20;

/** 排除规则（路径归一后匹配） */
const EXCLUDED_PATTERNS: ReadonlyArray<{ pattern: RegExp; reason: string }> = [
  { pattern: /\.lock$/, reason: '锁文件' },
  { pattern: /-lock\.(json|yaml|yml)$/, reason: '锁文件' },
  { pattern: /package-lock\.json$/, reason: '锁文件' },
  { pattern: /yarn\.lock$/, reason: '锁文件' },
  { pattern: /pnpm-lock\.yaml$/, reason: '锁文件' },
  { pattern: /cargo\.lock$/, reason: '锁文件' },
  { pattern: /gemfile\.lock$/, reason: '锁文件' },
  { pattern: /poetry\.lock$/, reason: '锁文件' },
  { pattern: /composer\.lock$/, reason: '锁文件' },
  { pattern: /flake\.lock$/, reason: '锁文件' },
  { pattern: /\.min\.(js|css)$/, reason: '压缩产物' },
  { pattern: /\.generated\./, reason: '生成产物' },
  { pattern: /\.snap$/, reason: '快照文件' },
  { pattern: /\.map$/, reason: 'source map' },
  { pattern: /^dist\//, reason: '构建产物' },
  { pattern: /^build\//, reason: '构建产物' },
  { pattern: /^out\//, reason: '构建产物' },
  { pattern: /(^|\/)node_modules\//, reason: '依赖目录' },
  { pattern: /(^|\/)vendor\//, reason: '第三方目录' },
  { pattern: /\.(png|jpg|jpeg|gif|ico|webp|avif)$/, reason: '图片' },
  { pattern: /\.(woff|woff2|ttf|eot|otf)$/, reason: '字体' },
  { pattern: /\.(pdf|zip|tar|gz|rar|7z)$/, reason: '二进制归档' },
];

/** 路径归一：反斜杠转正斜杠、去引号、去前缀 a/ b/、去首尾空白 */
export function normalizeReviewPath(rawPath: string): string {
  let normalized = (rawPath ?? '').trim().replace(/\\/g, '/');
  if (normalized.startsWith('"') && normalized.endsWith('"')) {
    normalized = normalized.slice(1, -1);
  }
  if (normalized.startsWith('a/') || normalized.startsWith('b/')) {
    normalized = normalized.slice(2);
  }
  return normalized;
}

/** 判定路径是否应排除，返回原因（空串表示参与审查） */
export function reviewExclusionReason(path: string): string {
  const normalized = normalizeReviewPath(path).toLowerCase();
  for (const rule of EXCLUDED_PATTERNS) {
    if (rule.pattern.test(normalized)) {
      return rule.reason;
    }
  }
  return '';
}

/** 文件 diff 累计器 */
interface FileAccumulator {
  path: string;
  linesAdded: number;
  linesRemoved: number;
  lines: string[];
  /** 是否已进入 hunk（区分文件头与变更内容） */
  inHunk: boolean;
}

/** 从 `diff --git` 行解析 b 侧路径（失败返回空串） */
function parseDiffGitPath(line: string): string {
  const match = /^diff --git a\/(.+) b\/(.+)$/.exec(line);
  return match ? normalizeReviewPath(match[2]) : '';
}

/** 从 `+++ b/...` 行解析路径（失败返回空串） */
function parsePlusPath(line: string): string {
  const raw = line.slice(4).trim();
  if (raw === '/dev/null') {
    return '';
  }
  return normalizeReviewPath(raw);
}

/**
 * 解析统一 diff 为审查快照。
 * 无法识别的文件段落按路径排除处理；无文件段落时返回空快照。
 */
export function parseUnifiedDiff(rawDiff: string): ReviewDiffSnapshot {
  const text = rawDiff ?? '';
  const files: ReviewDiffFile[] = [];
  const excluded: ExcludedReviewFile[] = [];
  let current: FileAccumulator | null = null;

  /** 收尾当前文件段：按排除规则分派 */
  const flush = (): void => {
    if (!current) {
      return;
    }
    const reason = reviewExclusionReason(current.path);
    if (reason) {
      excluded.push({
        path: current.path,
        reason,
        linesAdded: current.linesAdded,
        linesRemoved: current.linesRemoved,
      });
    } else if (current.path) {
      files.push({
        path: current.path,
        linesAdded: current.linesAdded,
        linesRemoved: current.linesRemoved,
        rawDiff: current.lines.join('\n'),
      });
    }
    current = null;
  };

  for (const line of text.split(/\r?\n/)) {
    if (line.startsWith('diff --git ')) {
      flush();
      const path = parseDiffGitPath(line);
      current = { path, linesAdded: 0, linesRemoved: 0, lines: [line], inHunk: false };
      continue;
    }
    if (!current) {
      continue;
    }
    current.lines.push(line);
    if (line.startsWith('@@')) {
      current.inHunk = true;
      continue;
    }
    // info 文件头仅在 hunk 之前生效；hunk 内以 `++`/`--` 开头的变更内容不会被误判为文件头
    if (!current.inHunk) {
      if (!current.path && line.startsWith('+++ ')) {
        current.path = parsePlusPath(line);
      }
      continue;
    }
    if (line.startsWith('+')) {
      current.linesAdded += 1;
    } else if (line.startsWith('-')) {
      current.linesRemoved += 1;
    }
  }
  flush();

  const totalAdded = files.reduce((sum, file) => sum + file.linesAdded, 0);
  const totalRemoved = files.reduce((sum, file) => sum + file.linesRemoved, 0);
  return { files, excluded, totalAdded, totalRemoved, rawDiff: text };
}

/**
 * 建议审查代理数量：小 diff 单代理，大 diff 按规模与文件数扩展，上限 16。
 */
export function getRecommendedReviewAgentCount(snapshot: ReviewDiffSnapshot): number {
  const totalLines = snapshot.totalAdded + snapshot.totalRemoved;
  const fileCount = snapshot.files.length;
  if (fileCount === 0) {
    return 0;
  }
  if (totalLines < 100 || fileCount <= 2) {
    return 1;
  }
  if (totalLines < 500) {
    return Math.min(2, fileCount);
  }
  if (totalLines < 2_000) {
    return Math.min(4, Math.ceil(fileCount / 3));
  }
  if (totalLines < 5_000) {
    return Math.min(8, Math.ceil(fileCount / 2));
  }
  return Math.min(16, fileCount);
}

/** 是否应把完整 diff 内联到审查提示（超限只给预览） */
export function shouldInlineReviewDiff(snapshot: ReviewDiffSnapshot): boolean {
  return (
    snapshot.rawDiff.length <= REVIEW_INLINE_DIFF_CHAR_LIMIT &&
    snapshot.files.length <= REVIEW_INLINE_FILE_LIMIT
  );
}

/** 生成 diff 内容预览：跳过文件头与 hunk 头，只保留变更内容行 */
export function getReviewDiffPreview(rawDiff: string, maxLines: number): string {
  const lines: string[] = [];
  for (const line of (rawDiff ?? '').split(/\r?\n/)) {
    if (
      line.startsWith('diff --git') ||
      line.startsWith('index ') ||
      line.startsWith('---') ||
      line.startsWith('+++') ||
      line.startsWith('@@')
    ) {
      continue;
    }
    lines.push(line);
    if (lines.length >= maxLines) {
      break;
    }
  }
  return lines.join('\n');
}

/** 敏感路径（默认不上送审查模型） */
const SENSITIVE_PATH_PATTERNS: ReadonlyArray<RegExp> = [
  /(^|\/)\.env(\..*)?$/i,
  /\.(pem|key|p12|pfx)$/i,
  /(^|\/)id_(rsa|ed25519)(\.pub)?$/i,
  /(^|\/)\.npmrc$/i,
  /(^|\/)\.git-credentials$/i,
  /(^|\/)secrets?\.(json|yaml|yml)$/i,
];

/** 判定路径是否为敏感文件（密钥/凭据/环境变量） */
export function isSensitiveReviewPath(path: string): boolean {
  const normalized = normalizeReviewPath(path);
  return SENSITIVE_PATH_PATTERNS.some((pattern) => pattern.test(normalized));
}

/**
 * 按文件数把参与审查的文件均衡分片（按变更行数做贪心分配）。
 * @param files 文件列表
 * @param groupCount 目标分片数
 */
export function chunkReviewFiles(
  files: ReadonlyArray<ReviewDiffFile>,
  groupCount: number,
): ReviewDiffFile[][] {
  const count = Math.max(1, Math.min(groupCount, files.length));
  const groups: ReviewDiffFile[][] = Array.from({ length: count }, () => []);
  const weights = new Array<number>(count).fill(0);
  const sorted = [...files].sort(
    (left, right) => right.linesAdded + right.linesRemoved - (left.linesAdded + left.linesRemoved),
  );
  for (const file of sorted) {
    let target = 0;
    for (let index = 1; index < count; index += 1) {
      if (weights[index] < weights[target]) {
        target = index;
      }
    }
    groups[target].push(file);
    weights[target] += file.linesAdded + file.linesRemoved;
  }
  return groups.filter((group) => group.length > 0);
}

