/**
 * reviewTargetCore — 审查目标解析纯核心（无 IO）。
 *
 * 把 `/review` 参数解析为外部 checkout 目录、PR 引用与补充重点，
 * 并生成传给审查模型的仓库定位指令。
 */

/** PR 审查目标引用 */
export interface ReviewPrRef {
  /** 仓库引用（github: owner/repo；带 host 前缀时为 host/owner/repo） */
  repo: string;
  /** PR 编号 */
  number: number;
  /** 原始文本（界面与日志展示） */
  raw: string;
}

/** 解析后的审查目标参数 */
export interface ParsedReviewTargetArgs {
  /** 外部 checkout 目录候选（尚未解析为绝对路径） */
  checkoutDir?: string;
  /** PR 引用（缺省表示审查本地改动） */
  pr?: ReviewPrRef;
  /** 用户补充审查重点 */
  focus: string;
}

/** 目录形态参数：`.`、`..`、`~`、绝对路径或盘符路径 */
const DIRECTORY_ARG_PATTERN = /^(?:\.{1,2}(?:[\\/]|$)|~(?:[\\/]|$)|[\\/]|[A-Za-z]:[\\/])/;

/** `owner/repo#N` 简写 */
const GITHUB_REF_PATTERN = /^([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+)#([1-9]\d*)$/;

/** `pr://owner/repo/N` 形式 */
const PR_SCHEME_PATTERN = /^pr:\/\/([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+)\/([1-9]\d*)\/?$/;

/** 把正整数文本解析为安全整数（非法返回 undefined） */
function parsePositiveInt(raw: string | undefined): number | undefined {
  if (raw === undefined || !/^[1-9]\d*$/.test(raw)) {
    return undefined;
  }
  const value = Number(raw);
  return Number.isSafeInteger(value) ? value : undefined;
}

/** 解析 GitHub PR 页面地址 */
function parseGithubPullUrl(text: string): ReviewPrRef | undefined {
  let url: URL;
  try {
    url = new URL(text);
  } catch {
    return undefined;
  }
  if (url.protocol !== 'https:' || url.hostname !== 'github.com') {
    return undefined;
  }
  const segments = url.pathname.split('/').filter(Boolean);
  if (segments.length < 4 || segments[2] !== 'pull') {
    return undefined;
  }
  const number = parsePositiveInt(segments[3]);
  if (number === undefined || !segments[0] || !segments[1]) {
    return undefined;
  }
  return { repo: `${segments[0]}/${segments[1]}`, number, raw: text };
}

/** 解析 `owner/repo#N` 简写 */
function parseGithubRef(text: string): ReviewPrRef | undefined {
  const match = GITHUB_REF_PATTERN.exec(text);
  if (!match) {
    return undefined;
  }
  const number = parsePositiveInt(match[3]);
  return number === undefined ? undefined : { repo: `${match[1]}/${match[2]}`, number, raw: text };
}

/** 解析 `pr://owner/repo/N` 形式 */
function parsePrSchemeRef(text: string): ReviewPrRef | undefined {
  const match = PR_SCHEME_PATTERN.exec(text);
  if (!match) {
    return undefined;
  }
  const number = parsePositiveInt(match[3]);
  return number === undefined ? undefined : { repo: `${match[1]}/${match[2]}`, number, raw: text };
}

/**
 * 解析 PR 引用：GitHub 页面地址、`pr://` 形式或 `owner/repo#N` 简写。
 * @param text 候选文本
 * @returns PR 引用；无法识别返回 undefined
 */
export function parseReviewPrRef(text: string): ReviewPrRef | undefined {
  const candidate = text.trim().replace(/[.,)\]>]+$/g, '');
  if (!candidate) {
    return undefined;
  }
  return parseGithubPullUrl(candidate) ?? parsePrSchemeRef(candidate) ?? parseGithubRef(candidate);
}

/** PR 引用展示文案 */
export function formatReviewPrLabel(ref: ReviewPrRef): string {
  return `PR ${ref.repo}#${ref.number}`;
}

/**
 * 解析 `/review` 参数：首个目录形态参数为外部 checkout，首个 PR 引用为 PR 目标，其余为补充重点。
 * @param args 命令参数列表
 * @returns 结构化审查目标参数
 */
export function parseReviewTargetArgs(args: readonly string[]): ParsedReviewTargetArgs {
  const rest = [...args];
  let checkoutDir: string | undefined;
  if (rest[0] !== undefined && DIRECTORY_ARG_PATTERN.test(rest[0])) {
    checkoutDir = rest.shift();
  }
  let pr: ReviewPrRef | undefined;
  const prIndex = rest.findIndex((arg) => parseReviewPrRef(arg) !== undefined);
  if (prIndex >= 0) {
    pr = parseReviewPrRef(rest.splice(prIndex, 1)[0] ?? '');
  }
  const focus = rest.join(' ').trim();
  return {
    ...(checkoutDir ? { checkoutDir } : {}),
    ...(pr ? { pr } : {}),
    focus,
  };
}

/** 仓库定位指令输入 */
export interface RepositoryInstructionInput {
  /** 审查根目录（外部 checkout 或临时 checkout 的绝对路径） */
  root: string;
  /** PR 引用（PR 审查时提供） */
  pr?: ReviewPrRef;
}

/**
 * 生成传给审查模型的仓库定位指令：说明 diff 路径基准与只读约束。
 * @param input 仓库定位输入
 * @returns 中文指令文本
 */
export function buildRepositoryInstruction(input: RepositoryInstructionInput): string {
  const target = input.pr
    ? `本次审查目标为 ${formatReviewPrLabel(input.pr)} 的只读临时 checkout：${input.root}。`
    : `本次审查目标为外部 checkout：${input.root}。`;
  return [
    target,
    'diff 中的文件路径均相对该目录；如需文件上下文，请只读访问该目录。',
    '禁止修改、构建、测试或执行该目录中的任何代码。',
  ].join('');
}
