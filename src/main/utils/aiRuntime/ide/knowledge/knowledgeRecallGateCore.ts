/**
 * knowledgeRecallGateCore — 知识库自动召回的排序类命中词面覆盖闸门
 *
 * 背景：关键词/FTS 与 RRF 融合分的量纲无法直接表达"绝对相关"（批内归一后
 * 第一名恒为高分），容易把仅命中常见单字/虚词的无关片段注入每轮上下文。
 * 本模块以去除虚词后的查询词面单元（中文二元组 / 英文词）在命中正文、名称、
 * 路径中的覆盖率作为准入闸门，只用于 `scoreKind === 'ranking'` 的自动召回；
 * 向量余弦（`relevance`）仍按绝对阈值判断。
 */

// info 自动召回词面闸门的覆盖率下限（显著不相关查询的覆盖率通常 < 0.1）
export const RECALL_LEXICAL_MIN_COVERAGE = 0.25;
// info 查询词面很少（≤2 个单元）时需要更高覆盖率
export const RECALL_LEXICAL_MIN_COVERAGE_SMALL_QUERY = 0.5;
// info 判定"少量查询词"的单元数上限
export const RECALL_LEXICAL_SMALL_QUERY_MAX_UNITS = 2;
// info 超过该单元数时要求至少命中两个有效单元
export const RECALL_LEXICAL_MULTI_MATCH_MIN_UNITS = 4;

/**
 * 判断命中的查询单元是否为稀有强锚点
 *
 * 含数字的技术标识（P0、3081、HTTP2 等）或长度足够的英文词，本身就是很强的相关性信号，
 * 即使片段里缺少中文虚词之外的其它查询词也可独立放行，避免「P0 故障」这类精准问题被覆盖率误杀。
 */
function isStrongRecallAnchor(unit: string): boolean {
  const hasHan = /\p{Script=Han}/u.test(unit);
  if (hasHan) {
    return false;
  }
  const hasLetter = /[a-z]/i.test(unit);
  const hasDigit = /\d/.test(unit);
  if (hasLetter && hasDigit) {
    return true;
  }
  if (!hasLetter && /^\d{3,}$/.test(unit)) {
    return true;
  }
  return hasLetter && unit.length >= 4;
}

// info 中文虚词/高频功能字（含该字的二元组不参与覆盖判定）
const CHINESE_STOP_CHARS = new Set(
  Array.from(
    '的了吗呢是我你他她它们这那哪个什么怎啊吧呀在有和与及或就都也还很太要会能可以请帮把被给让对从到为于之其并而但如若则所才只又再已曾将着过得地嘛啦哦嗯哈一二三多少几',
  ),
);

// info 英文停用词（不参与覆盖判定）
const ENGLISH_STOP_WORDS = new Set([
  'a',
  'an',
  'and',
  'are',
  'about',
  'can',
  'could',
  'do',
  'does',
  'for',
  'help',
  'how',
  'in',
  'is',
  'it',
  'me',
  'my',
  'of',
  'on',
  'or',
  'please',
  'should',
  'that',
  'the',
  'this',
  'to',
  'we',
  'what',
  'when',
  'where',
  'which',
  'who',
  'why',
  'with',
  'would',
  'you',
]);

// info 词面覆盖闸门结果
export interface RecallLexicalGateResult {
  /** 是否放行 */
  pass: boolean;
  /** 命中的有效查询单元数 */
  matchedUnits: number;
  /** 查询有效单元总数 */
  unitCount: number;
  /** 覆盖率（matchedUnits / unitCount） */
  coverage: number;
  /** 是否命中稀有强锚点（含数字技术标识或足够长的英文词） */
  hasStrongAnchor: boolean;
}

// info 归一化文本（NFKC + 小写 + 折叠空白）
function normalizeGateText(value: string): string {
  return value
    .normalize('NFKC')
    .toLocaleLowerCase('zh-CN')
    .replace(/\s+/gu, ' ')
    .trim();
}

/**
 * 提取用于词面覆盖判定的查询单元（去虚词）
 * @param normalizedQuery 已归一化查询
 * @returns 有效查询单元列表
 */
export function extractRecallGateUnits(normalizedQuery: string): string[] {
  const units: string[] = [];
  const seen = new Set<string>();
  for (const token of normalizedQuery.split(/[^\p{L}\p{N}_.+#/-]+/u).filter(Boolean)) {
    // info 非中文词：长度至少 2 且不在英文停用词表
    if (!/\p{Script=Han}/u.test(token)) {
      if (token.length >= 2 && !ENGLISH_STOP_WORDS.has(token) && !seen.has(token)) {
        seen.add(token);
        units.push(token);
      }
      continue;
    }
    // info 中文：仅取不含虚词字的相邻二元组
    const characters = Array.from(token);
    for (let index = 0; index < characters.length - 1; index += 1) {
      const left = characters[index] as string;
      const right = characters[index + 1] as string;
      if (CHINESE_STOP_CHARS.has(left) || CHINESE_STOP_CHARS.has(right)) {
        continue;
      }
      const bigram = `${left}${right}`;
      if (!seen.has(bigram)) {
        seen.add(bigram);
        units.push(bigram);
      }
    }
  }
  return units;
}

/**
 * 判断排序类自动召回命中是否通过词面覆盖闸门
 * @param query 查询原文
 * @param haystack 命中标题/名称/路径/片段拼接文本
 * @returns 闸门结果（含覆盖率诊断信息）
 */
export function evaluateRecallLexicalGate(
  query: string,
  haystack: string,
): RecallLexicalGateResult {
  const normalizedQuery = normalizeGateText(query);
  const normalizedText = normalizeGateText(haystack);
  const units = extractRecallGateUnits(normalizedQuery);
  if (units.length === 0 || normalizedText.length === 0) {
    return {
      pass: false,
      matchedUnits: 0,
      unitCount: units.length,
      coverage: 0,
      hasStrongAnchor: false,
    };
  }
  // info 统计在命中文本中出现的有效查询单元，并识别稀有强锚点
  let matchedUnits = 0;
  let hasStrongAnchor = false;
  for (const unit of units) {
    if (normalizedText.includes(unit)) {
      matchedUnits += 1;
      if (isStrongRecallAnchor(unit)) {
        hasStrongAnchor = true;
      }
    }
  }
  const coverage = matchedUnits / units.length;
  // info 覆盖率下限：极短查询要求更高；较长查询至少命中两个有效单元
  const minCoverage =
    units.length <= RECALL_LEXICAL_SMALL_QUERY_MAX_UNITS
      ? RECALL_LEXICAL_MIN_COVERAGE_SMALL_QUERY
      : RECALL_LEXICAL_MIN_COVERAGE;
  const enoughMatches =
    units.length > RECALL_LEXICAL_MULTI_MATCH_MIN_UNITS ? matchedUnits >= 2 : matchedUnits >= 1;
  // info 命中稀有强锚点（P0/3081 等）时单锚点即可放行；否则按覆盖率和有效单元数量判定
  const pass =
    hasStrongAnchor
    || (matchedUnits >= 1 && enoughMatches && coverage >= minCoverage);
  return { pass, matchedUnits, unitCount: units.length, coverage, hasStrongAnchor };
}
