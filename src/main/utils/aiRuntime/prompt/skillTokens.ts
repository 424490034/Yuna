/**
 * 技能触发 token 门控：/skill:<name> token 的边界正则与合法性判定。
 * token 形态：一段空白或行首定界 + 名称（裸名或碰撞命名空间 <ns>/<name>，
 * 恰一段 /；更深层路径永不匹配）。
 */

/** 技能 token 正则（全局；group1 = 前置定界，group2 = 技能名） */
export const SKILL_TOKEN_RE = /(^|\s)\/skill:([^\s/]+(?:\/[^\s/]+)?)(?=\s|$)/g;

/**
 * 判定草稿是否以 TUI 本地执行符开头（下游分支原样消费的草稿）。
 * @param text 待判定文本
 */
export function isLocalExecutionDraft(text: string): boolean {
  const trimmedStart = text.trimStart();
  if (trimmedStart.startsWith('!')) return true;
  if (trimmedStart.charCodeAt(0) !== 36 /* $ */) return false;
  if (trimmedStart.charCodeAt(1) === 123 /* { */) return false;
  const sigilLength = trimmedStart.charCodeAt(1) === 36 /* $ */ ? 2 : 1;
  const next = trimmedStart.charCodeAt(sigilLength);
  if (Number.isNaN(next)) return true;
  return next === 32 /* space */ || next === 9 /* tab */ || next === 10 /* LF */ || next === 13; /* CR */
}

/**
 * 判定文本中的 /skill:<name> token 是调用而非其他斜杠命令或本地执行符的正文。
 * @param text 待判定文本
 */
export function allowsSkillTokens(text: string): boolean {
  const trimmedStart = text.trimStart();
  if (trimmedStart.startsWith('/skill:')) return true;
  if (trimmedStart.startsWith('/')) return false;
  return !isLocalExecutionDraft(trimmedStart);
}
