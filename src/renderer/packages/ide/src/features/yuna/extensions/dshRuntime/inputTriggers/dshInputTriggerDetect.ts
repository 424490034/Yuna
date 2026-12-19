/** 官方 input-trigger 的纯文本检测实现。 */
import type { TriggerChar, TriggerGuard, TriggerHit } from './dshInputTriggerTypes';

/** 字母、数字和下划线阻挡斜杠触发。 */
const WORD_CHAR = /[\p{L}\p{N}_]/u;
/** 任意空白都结束普通 token。 */
const WHITESPACE = /\s/u;

/** 读取光标前仍在编辑的 @ token；引号形态允许空格。 */
function activeAtToken(draft: string, caret: number): { prefix: string; query: string; quoted: boolean } | undefined {
  const beforeCursor = draft.slice(0, caret);
  const quoted = /(?:^|\s)(@"([^"]*))$/u.exec(beforeCursor);
  if (quoted?.[1] !== undefined && quoted[2] !== undefined) {
    return { prefix: quoted[1], query: quoted[2], quoted: true };
  }
  const plain = /(?:^|\s)(@([^\s]*))$/u.exec(beforeCursor);
  if (plain?.[1] === undefined || plain[2] === undefined) return undefined;
  return { prefix: plain[1], query: plain[2], quoted: false };
}

/** 判断触发字符是否位于官方允许的词边界。 */
function boundaryOk(draft: string, index: number, char: TriggerChar): boolean {
  if (index === 0) return true;
  const previous = draft.charAt(index - 1);
  if (WHITESPACE.test(previous)) return true;
  if (WORD_CHAR.test(previous)) return false;
  if (char !== '/') return true;
  if (previous === '/' || previous === '\\') return false;
  return !(previous === ':' && index >= 2 && !WHITESPACE.test(draft.charAt(index - 2)));
}

/** 按官方门禁与 URL 例外检测光标处的 trigger。 */
export function detectDshTrigger(draft: string, caret: number, guard: TriggerGuard): TriggerHit | null {
  if (guard.tier === 'frozen') return null;
  const at = activeAtToken(draft, caret);
  if (at !== undefined) {
    const start = caret - at.prefix.length;
    return {
      trigger: '@', query: at.query, quoted: at.quoted,
      position: draft.search(/\S/) === start ? 'leading' : 'inline',
      span: { start, end: caret, draftRev: 0 },
    };
  }
  for (let index = caret - 1; index >= 0; index -= 1) {
    const char = draft.charAt(index);
    if (WHITESPACE.test(char)) return null;
    if (char !== '/' || guard.tier === 'claimed' || !boundaryOk(draft, index, '/')) continue;
    return {
      trigger: '/', query: draft.slice(index + 1, caret), quoted: false,
      position: draft.search(/\S/) === index ? 'leading' : 'inline',
      span: { start: index, end: caret, draftRev: 0 },
    };
  }
  return null;
}
