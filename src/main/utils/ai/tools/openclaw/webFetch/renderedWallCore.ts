/**
 * 渲染后文本墙识别：判定远端 reader 返回的短文本是否为验证码或挑战页
 */
import {
  blockedResult,
  isChallengeTitle,
  noWall,
  type BotWallResult,
  type RenderedWallInput,
} from './botWallShared';

// 渲染后墙页体积上限
const RENDERED_WALL_MAX_CHARS = 2048;

// 渲染后墙页常见短语
const RENDERED_WALL_PHRASES = [
  'verify you are human',
  'are you a robot',
  'access to this page has been denied',
  'blocked by network security',
  'enable javascript',
  'javascript required',
  'checking your browser',
];

// 识别远端 reader 返回文本是否为墙页
export function detectRenderedWall(input: RenderedWallInput): BotWallResult {
  const text = input.text.trim();
  const limit = input.maxChars ?? RENDERED_WALL_MAX_CHARS;
  if (!text || text.length > limit) {
    return noWall();
  }
  if (isChallengeTitle(input.title)) {
    return blockedResult({
      kind: 'challenge',
      reason: `title:${input.title?.toLowerCase() ?? ''}`,
    });
  }
  const lower = text.toLowerCase();
  const phrase = RENDERED_WALL_PHRASES.find((item) => lower.includes(item));
  if (phrase) {
    return blockedResult({ kind: 'challenge', reason: `rendered:${phrase}` });
  }
  return noWall();
}
