/**
 * conventionalValidationCore — 提交信息校验纯核心（洋葱圈 Core 层）
 * ：校验 scope 结构、摘要长度与尾标点、约定类型与改动文件一致性，并给出
 * filler/meta 提示；类型集合默认仓库七类，可参数化扩展。仅做结构校验，
 * 不执行英文时态判断，避免中文正文误报。
 */

import type { ConventionalCommitType } from './conventionalCommitCore';

/** 默认提交类型集合（与仓库规范七类一致） */
export const CONVENTIONAL_TYPES: readonly ConventionalCommitType[] = [
  'feat',
  'fix',
  'docs',
  'style',
  'refactor',
  'test',
  'chore',
];

/** 摘要建议长度上限（超过给出告警） */
export const SUMMARY_RECOMMENDED_MAX = 72;

/** 摘要硬性长度上限（超过阻断提交） */
export const SUMMARY_HARD_MAX = 100;

/** scope 允许字符集：小写字母或数字开头，后续允许小写字母、数字与 . _ - / */
const SCOPE_RE = /^[a-z0-9][a-z0-9._/-]*$/;

/** scope 最大层级（两段） */
const SCOPE_MAX_SEGMENTS = 2;

/** 摘要尾部标点 */
const TRAILING_PUNCTUATION_RE = /[。．.！!？?；;，,、：:]+$/;

/** 测试文件路径特征 */
const TEST_PATH_RE = /(^|\/)(__tests__|tests?)(\/|$)|\.(test|spec)\.[a-z]+$/i;

/** 文档文件路径特征 */
const DOCS_PATH_RE = /\.md$|\.mdx$|\.txt$|(^|\/)docs?\//i;

/** 代码文件扩展名特征 */
const CODE_PATH_RE = /\.(ts|tsx|js|jsx|mjs|cjs|vue|svelte|py|go|rs|java|kt|c|cpp|h|hpp|cs|css|scss|less|html)$/i;

/** 笼统/元描述摘要特征 */
const FILLER_PATTERNS: readonly RegExp[] = [
  /^(更新|修改|调整|变更|优化|处理|完善)(代码|文档|内容|逻辑|功能)?$/,
  /^(update|change|changes|fix|fixes|wip|minor)(\s+\w+)?$/i,
];

/** 变更文件输入（字符串仅表示路径，状态视为未知） */
export interface CommitChangedFile {
  /** 仓库/工作区相对路径 */
  path: string;
  /** 变更类型（缺省未知） */
  status?: 'added' | 'modified' | 'deleted' | 'renamed' | 'unknown';
  /** 是否仅格式变更（style 一致性校验用，缺省未知） */
  formattingOnly?: boolean;
}

/** 校验输入 */
export interface CommitValidationInput {
  /** 提交类型（字符串以支持参数化类型集合） */
  type: string;
  /** scope（可选） */
  scope?: string;
  /** 摘要 */
  subject: string;
  /** 正文（仅用于扩展，不做英文时态判断） */
  body?: string;
  /** 改动文件集合 */
  changedFiles?: ReadonlyArray<string | CommitChangedFile>;
  /** 项目名（用于拒绝同名 scope） */
  projectName?: string;
  /** 允许的提交类型集合（缺省为仓库七类） */
  allowedTypes?: readonly string[];
}

/** 校验结果 */
export interface CommitValidationResult {
  /** 阻断级错误 */
  errors: string[];
  /** 提示级告警 */
  warnings: string[];
}

/** 将字符串或文件对象统一为文件对象 */
function toChangedFile(value: string | CommitChangedFile): CommitChangedFile {
  return typeof value === 'string' ? { path: value } : value;
}

/** 校验 scope 层级、字符集、大小写与项目名冲突 */
function validateScope(input: CommitValidationInput, errors: string[]): void {
  const scope = input.scope?.trim();
  if (!scope) {
    return;
  }
  const segments = scope.split('/');
  if (segments.length > SCOPE_MAX_SEGMENTS) {
    errors.push(`scope 最多两段，当前为 ${segments.length} 段：${scope}`);
  }
  if (segments.some((segment) => segment.length === 0)) {
    errors.push(`scope 存在空段：${scope}`);
  }
  if (!SCOPE_RE.test(scope)) {
    errors.push(`scope 只能使用小写字母、数字与 . _ - /：${scope}`);
  }
  const projectName = input.projectName?.trim();
  if (projectName && scope.toLowerCase() === projectName.toLowerCase()) {
    errors.push(`scope 不能直接使用项目名：${scope}`);
  }
}

/** 校验摘要非空、长度与尾标点 */
function validateSummary(
  subject: string,
  errors: string[],
  warnings: string[],
): void {
  const summary = subject.trim();
  if (!summary) {
    errors.push('摘要不能为空');
    return;
  }
  const length = Array.from(summary).length;
  if (length > SUMMARY_HARD_MAX) {
    errors.push(`摘要超过硬性上限 ${SUMMARY_HARD_MAX} 字符（当前 ${length}）`);
  } else if (length > SUMMARY_RECOMMENDED_MAX) {
    warnings.push(`摘要超过建议长度 ${SUMMARY_RECOMMENDED_MAX} 字符（当前 ${length}）`);
  }
  if (TRAILING_PUNCTUATION_RE.test(summary)) {
    warnings.push('摘要结尾不要使用标点符号');
  }
}

/** 校验 docs/test/style/refactor 与改动文件的一致性 */
function validateTypeFileConsistency(
  type: string,
  files: CommitChangedFile[],
  warnings: string[],
): void {
  const paths = files.map((file) => file.path);
  if (type === 'docs' && paths.length > 0 && !paths.some((path) => DOCS_PATH_RE.test(path))) {
    warnings.push('docs 提交未涉及文档文件');
  }
  if (type === 'test' && paths.length > 0 && !paths.some((path) => TEST_PATH_RE.test(path))) {
    warnings.push('test 提交未涉及测试文件');
  }
  if (type === 'style') {
    const hasNonFormatCode = files.some(
      (file) => file.formattingOnly === false && CODE_PATH_RE.test(file.path),
    );
    if (hasNonFormatCode) {
      warnings.push('style 提交包含非格式化的代码变更');
    }
  }
  if (type === 'refactor' && files.some((file) => file.status === 'added')) {
    warnings.push('refactor 提交包含新增文件，新增能力通常应使用 feat');
  }
}

/** 校验摘要是否为笼统/元描述 */
function validateFiller(subject: string, warnings: string[]): void {
  const core = subject.trim().replace(TRAILING_PUNCTUATION_RE, '').trim();
  if (core.length === 0) {
    return;
  }
  if (FILLER_PATTERNS.some((pattern) => pattern.test(core))) {
    warnings.push(`摘要「${core}」过于笼统，建议说明具体改动`);
  }
}

/** 校验提交信息，返回阻断级错误与提示级告警 */
export function validateCommitMessage(
  input: CommitValidationInput,
): CommitValidationResult {
  const errors: string[] = [];
  const warnings: string[] = [];
  const allowedTypes = input.allowedTypes ?? CONVENTIONAL_TYPES;
  if (!allowedTypes.includes(input.type)) {
    errors.push(`未知的提交类型：${input.type}`);
  }
  validateScope(input, errors);
  validateSummary(input.subject, errors, warnings);
  const files = (input.changedFiles ?? []).map(toChangedFile);
  validateTypeFileConsistency(input.type, files, warnings);
  validateFiller(input.subject, warnings);
  return { errors, warnings };
}
