/**
 * 反爬墙识别共享类型与结果构造函数
 */
export type BotWallKind =
  | 'none'
  | 'challenge'
  | 'captcha'
  | 'rate_limit'
  | 'forbidden'
  | 'http_error';

// 反爬墙识别输入
export interface BotWallInput {
  status: number;
  contentType?: string | null;
  headers?: Record<string, string | null | undefined>;
  body?: string;
}

// 反爬墙识别结果
export interface BotWallResult {
  blocked: boolean;
  kind: BotWallKind;
  vendor?: string;
  reason: string;
  switchSource: boolean;
  retryAfterMs?: number;
  message?: string;
}

// 渲染后文本墙识别输入
export interface RenderedWallInput {
  text: string;
  title?: string;
  maxChars?: number;
}

// 挑战页标题片段
export const CHALLENGE_TITLE_PHRASES = [
  'just a moment',
  'attention required',
  'checking your browser',
  'one more step',
  'ddos-guard',
  'security check',
  'verify you are human',
  'are you a robot',
  'access denied',
  '安全验证',
  '人机验证',
  '访问验证',
  '正在检查您的浏览器',
];

// 构造未命中结果
export function noWall(): BotWallResult {
  return { blocked: false, kind: 'none', reason: 'none', switchSource: false };
}

// 构造命中结果
export function blockedResult(params: {
  kind: BotWallKind;
  reason: string;
  vendor?: string;
  retryAfterMs?: number;
}): BotWallResult {
  const label = params.vendor ? `Blocked by ${params.vendor}` : 'Blocked';
  const hint =
    params.kind === 'rate_limit'
      ? 'Rate limited; retry later, use another source, or enable Firecrawl.'
      : 'The page is a bot-protection challenge; try another source, enable Firecrawl, or retry later.';
  return {
    blocked: true,
    kind: params.kind,
    vendor: params.vendor,
    reason: params.reason,
    switchSource: true,
    retryAfterMs: params.retryAfterMs,
    message: `${label}: ${hint}`,
  };
}

// 判断标题是否像挑战页
export function isChallengeTitle(title: string | undefined): boolean {
  if (!title) {
    return false;
  }
  const lower = title.toLowerCase();
  return CHALLENGE_TITLE_PHRASES.some((phrase) => lower.includes(phrase));
}
