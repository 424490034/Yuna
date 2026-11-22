/**
 * 会话检索词解析核心
 *
 * 口径：
 * - 空白分隔的每个词拆为字母/数字串与中日韩单字词元，末段按词前缀匹配；
 * - 大小写与拉丁重音不敏感，中文按连续单字匹配（`构建流程` 命中 "这里构建流程"）；
 * - `match` 供 FTS5 MATCH 使用，`test`/`locate` 供标题与结果整形使用，
 *   `normalizeForIndex` 生成与 MATCH 口径一致的索引文本。
 */

/** 词元切分：单个中日韩字，或连续的非中日韩字母/数字串 */
const SEGMENT = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]|(?:(?![\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}])[\p{L}\p{N}])+/gu;

/** 判断词元是否全为 ASCII */
function isAscii(token: string): boolean {
  for (let index = 0; index < token.length; index += 1) {
    if (token.charCodeAt(index) > 0x7f) {
      return false;
    }
  }
  return true;
}

/** 一次检索的解析结果 */
export interface SessionWordQuery {
  /** FTS5 MATCH 表达式：每个词转前缀短语（`git-commit` → `"git commit"*`） */
  match: string;
  /** 原始检索词（用于展示） */
  terms: string[];
  /** 文本是否按 FTS5 口径命中全部词 */
  test(text: string): boolean;
  /** 首个命中在文本中的字符区间；未命中返回 undefined */
  locate(text: string): { start: number; end: number } | undefined;
}

/** 带位置的词元 */
interface PlacedToken {
  /** 折叠后的词元 */
  token: string;
  /** 起始字符下标 */
  start: number;
  /** 结束字符下标 */
  end: number;
}

/** 大小写折叠并去除拉丁重音，与 unicode61 索引口径一致 */
function ftsFold(text: string): string {
  return text
    .toLowerCase()
    .normalize('NFD')
    .replace(/(\p{Script=Latin})\p{M}+/gu, '$1')
    .normalize('NFC');
}

/** 折叠单个词元（ASCII 仅需小写，其余走重音折叠） */
function foldToken(token: string): string {
  return isAscii(token) ? token.toLowerCase() : ftsFold(token);
}

/** 按索引口径切分文本（中日韩逐字、其余按字母数字串） */
function segmentText(text: string): PlacedToken[] {
  const tokens: PlacedToken[] = [];
  for (const match of text.matchAll(SEGMENT)) {
    const start = match.index ?? 0;
    tokens.push({ token: match[0], start, end: start + match[0].length });
  }
  return tokens;
}

/** 生成与 FTS5 分词口径一致的索引文本（中日韩单字以空格分隔） */
export function normalizeForIndex(text: string): string {
  return segmentText(text)
    .map((placed) => placed.token)
    .join(' ');
}

/** 判断短语是否作为连续词元出现且末段为前缀 */
function hasPhrasePrefix(tokens: readonly string[], phrase: readonly string[]): boolean {
  const last = phrase.length - 1;
  if (last < 0) {
    return false;
  }
  for (let start = 0; start + last < tokens.length; start += 1) {
    if (!tokens[start + last].startsWith(phrase[last])) {
      continue;
    }
    let index = 0;
    while (index < last && tokens[start + index] === phrase[index]) {
      index += 1;
    }
    if (index === last) {
      return true;
    }
  }
  return false;
}

/** 将一个检索词拆为折叠后的短语词元 */
function termPhrase(term: string): string[] {
  return segmentText(ftsFold(term)).map((placed) => placed.token);
}

/**
 * 解析检索词
 *
 * @param query 原始检索串
 * @returns 解析结果；不含任何字母、数字或中日韩字时返回 undefined
 */
export function wordQuery(query: string): SessionWordQuery | undefined {
  const terms = query.split(/\s+/u).filter((term) => /[\p{L}\p{N}]/u.test(term));
  const phrases = terms.map(termPhrase).filter((phrase) => phrase.length > 0);
  if (phrases.length === 0) {
    return undefined;
  }
  return {
    match: phrases.map((phrase) => `"${phrase.join(' ')}"*`).join(' '),
    terms,
    test: (text) => {
      const tokens = segmentText(text).map((placed) => foldToken(placed.token));
      return phrases.every((phrase) => hasPhrasePrefix(tokens, phrase));
    },
    locate: (text) => {
      const longest = Math.max(...phrases.map((phrase) => phrase.length));
      // 仅保留最近 longest 个词元：命中必然是结束于最新词元的短语
      const recent: PlacedToken[] = [];
      for (const placed of segmentText(text)) {
        recent.push({ token: foldToken(placed.token), start: placed.start, end: placed.end });
        if (recent.length > longest) {
          recent.shift();
        }
        for (const phrase of phrases) {
          const first = recent.length - phrase.length;
          if (first < 0 || !hasPhrasePrefix(recent.slice(first).map((item) => item.token), phrase)) {
            continue;
          }
          return { start: recent[first].start, end: recent[recent.length - 1].end };
        }
      }
      return undefined;
    },
  };
}
