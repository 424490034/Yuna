/**
 * conventionalCommitCore — 智能 commit 信息生成纯核心（洋葱圈 Core 层）
 * ：对工作区 diff 做 conventional commit 类型推断与提交信息生成。
 * 分层：LLM 生成（主路径，提示词构建 + 响应解析）→ 启发式类型推断（兜底）；
 * 提交信息遵循仓库规范：type(scope): description，中文描述，七类型枚举。
 * diff 截断与消息片段拼接统一走码点安全核心，emoji/CJK 不会被截成半个字符。
 */

import {
  joinCommitTextParts,
  truncateCommitCodePointsOrThrow,
} from './commitCodePointCore';

/** conventional commit 七类型 */
export type ConventionalCommitType =
  | 'feat'
  | 'fix'
  | 'docs'
  | 'style'
  | 'refactor'
  | 'test'
  | 'chore';

/** 七类型集合（校验用） */
const COMMIT_TYPES: ConventionalCommitType[] = [
  'feat',
  'fix',
  'docs',
  'style',
  'refactor',
  'test',
  'chore',
];

/** 类型中文判据表（提示词用；同时是启发式规则的文档化） */
export const COMMIT_TYPE_GUIDE: Record<ConventionalCommitType, string> = {
  feat: '新功能/新能力（用户可感知的新行为）',
  fix: '缺陷修复（修复错误行为，不改能力面）',
  docs: '纯文档变更（README/注释/说明）',
  style: '纯格式调整（空格/格式化/分号，不改逻辑）',
  refactor: '重构（既非新增功能也非修缺陷的代码变更）',
  test: '测试相关（新增/修改测试）',
  chore: '构建/依赖/配置/工具链等杂项维护',
};

/** 送入提示词的 diff 上限（超长截断，保头部：diff 摘要信息集中在文件头与首个 hunk） */
export const COMMIT_DIFF_MAX_CHARS = 12_000;

/** 提交信息解析结果 */
export interface ParsedCommitMessage {
  type: ConventionalCommitType;
  scope?: string;
  description: string;
}

/** 构建提交信息生成的用户提示词（diff 截断 + 规范成文 + 输出格式约束） */
export function buildCommitMessagePrompt(diffText: string): string {
  const bounded = truncateCommitCodePointsOrThrow({
    text: diffText,
    maxCodePoints: COMMIT_DIFF_MAX_CHARS,
    ellipsis: '\n…（diff 超长部分已省略）',
  });
  const guide = (Object.entries(COMMIT_TYPE_GUIDE) as Array<[ConventionalCommitType, string]>)
    .map(([type, desc]) => `- ${type}: ${desc}`)
    .join('\n');
  return [
    '<git_diff>',
    bounded,
    '</git_diff>',
    '',
    'Based on the diff, generate ONE commit message line.',
    'Format: type(scope): 中文描述',
    `- type must be exactly one of: ${COMMIT_TYPES.join(' / ')}`,
    '- scope optional (affected module/page in English, no spaces); omit parentheses when not applicable',
    '- 中文描述简洁说明「做了什么与为什么」，≤50 字，不加句号，不用 Markdown',
    'Type guide:',
    guide,
    '',
    'Reply with the commit message line only.',
  ].join('\n');
}

/** 从 LLM 响应解析提交信息（扫描首个匹配行；非法类型/无匹配返回 null） */
export function parseCommitMessageResponse(
  text: string,
): ParsedCommitMessage | null {
  const re = /^(feat|fix|docs|style|refactor|test|chore)(?:\(([^)]+)\))?:\s*(.+)$/;
  for (const raw of text.split('\n')) {
    const match = re.exec(raw.trim());
    if (match) {
      const description = match[3].trim().replace(/[。.]\s*$/, '');
      if (!description) {
        continue;
      }
      return {
        type: match[1] as ConventionalCommitType,
        ...(match[2] ? { scope: match[2].trim() } : {}),
        description,
      };
    }
  }
  return null;
}

/** 格式化提交信息（scope 缺省时省略括号；空 scope 显式跳过） */
export function formatCommitMessage(parsed: ParsedCommitMessage): string {
  const head = joinCommitTextParts({
    parts: [parsed.type, parsed.scope ? `(${parsed.scope})` : ''],
    separator: '',
  });
  return `${head}: ${parsed.description}`;
}

/** 判断路径集合是否全部匹配给定正则（空集合返回 false，不做无据推断） */
function allMatch(paths: string[], re: RegExp): boolean {
  return paths.length > 0 && paths.every((p) => re.test(p));
}

/** 测试文件路径特征 */
const TEST_PATH_RE = /(^|\/)(__tests__|tests?)(\/|$)|\.(test|spec)\.[a-z]+$/i;
/** 文档文件路径特征 */
const DOCS_PATH_RE = /\.md$|\.mdx$|\.txt$|(^|\/)docs?\//i;
/** 纯配置/杂项路径特征（代码扩展名之外） */
const CHORE_PATH_RE = /\.(json|ya?ml|toml|ini|cfg|lock)$|(^|\/)\.(github|husky|vscode)\//i;
/** 代码扩展名（chore 判定的排除面） */
const CODE_PATH_RE = /\.(ts|tsx|js|jsx|mjs|cjs|vue|svelte|py|go|rs|java|kt|c|cpp|h|hpp|cs|css|scss|less|html)$/i;

/**
 * 启发式类型推断（LLM 失败/不可用时的兜底；基于 diff 涉及的文件路径与增删形态）：
 * 1. 全部测试文件 → test；2. 全部文档 → docs；
 * 3. 全部配置/锁文件（无代码文件）→ chore；
 * 4. 纯新增行（无删除）→ feat；5. 其余 → refactor（中性兜底）
 */
export function inferCommitTypeFromDiff(diffText: string): ConventionalCommitType {
  // info 提取 diff 涉及文件路径（+++ b/ 行），忽略 /dev/null
  const paths = [...diffText.matchAll(/^\+\+\+ b\/(.+)$/gm)]
    .map((m) => m[1])
    .filter((p) => p !== '/dev/null');
  if (paths.length === 0) {
    return 'refactor';
  }
  if (allMatch(paths, TEST_PATH_RE)) {
    return 'test';
  }
  if (allMatch(paths, DOCS_PATH_RE)) {
    return 'docs';
  }
  if (!paths.some((p) => CODE_PATH_RE.test(p)) && allMatch(paths, CHORE_PATH_RE)) {
    return 'chore';
  }
  // info 增删形态：仅新增（+ 行多于 - 行且无删除）视作能力新增；其余中性 refactor
  let added = 0;
  let removed = 0;
  for (const line of diffText.split('\n')) {
    if (line.startsWith('+') && !line.startsWith('+++')) {
      added += 1;
    } else if (line.startsWith('-') && !line.startsWith('---')) {
      removed += 1;
    }
  }
  return removed === 0 && added > 0 ? 'feat' : 'refactor';
}
