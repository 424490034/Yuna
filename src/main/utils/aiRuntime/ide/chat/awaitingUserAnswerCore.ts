/**
 * awaitingUserAnswerCore — 末轮正文「向用户提问」判定纯核心（洋葱圈 Core 层）
 *
 * 职责：识别模型末轮输出是否在等用户确认/答复。这类轮次不得触发自动续跑
 * （否则模型自问自答形成空转：上一轮问「需要我继续吗」，下一轮自己答「好的」，
 * 再问下一句，循环往复消耗 token 且不产出）。
 *
 * 判定采用「段落 + 收尾句」结构化分析，而非整段关键词匹配：
 * - 收尾提问强度分级：cue（把控制权交回用户，如「请确认」「告诉我」）>
 *   request（明确向用户发问，含第二人称或非 ASCII 问句）> question（仅疑问形状）> none；
 * - 倒数第二段的 cue 不会被末段陈述撤回（指令仍在）；
 * - 选项 + 推荐属于「把选择权交回用户」，不算自答；
 * - 末段为散文陈述时视为模型自答（不阻塞续跑）。
 *
 * 判定偏保守：宁可漏判（继续续跑）也不误判（误杀本该续跑的轮次）。
 */

/** 收尾提问强度分级 */
export type AskStrength = 'none' | 'question' | 'request' | 'cue';

/** markdown 引用/列表/编号前缀 */
const MARKDOWN_PREFIX_RE = /^(?:>\s*)?(?:(?:[-*+]|\d+[.)])\s+)*/;

/** 显式提问标签（Q1: / ask: ） */
const PROMPT_LABEL_RE = /^(?:q(?:uestion)?|ask)\s*\d*\s*[:.)-]\s*/i;

/** 行内强调标记 */
const INLINE_EMPHASIS_RE = /(\*\*|__)(.*?)\1/g;

/** 整行包裹强调（*…* / _…_ / ***…***） */
const WRAPPED_EMPHASIS_RE = /^(\*\*\*|\*\*|\*|___|__|_)([\s\S]+)\1$/;

/** 选项行（列表项） */
const OPTION_LINE_RE = /^(?:[-*+]|\d+[.)])\s+\S/;

/** 推荐语（I recommend / 我的建议） */
const RECOMMENDATION_RE = /^(?:i(?:'d| would)?\s+recommend|(?:my\s+)?recommendation|我(?:建议|推荐))/i;

/** 选择确认语（go with / proceed with） */
const CHOICE_CONFIRMATION_RE = /^(?:go|proceed|continue|stick)\s+with\b/i;

/** 疑问词开头 */
const QUESTION_PROMPT_RE =
  /^(?:what|which|when|where|why|how|who|whom|whose|do|does|did|can|could|would|will|should|is|are|am|may|shall)\b/i;

/** 指向用户的词（广义：含我们/我们的） */
const USER_DIRECTED_PROMPT_RE = /\b(?:you|your|we|our)\b/i;

/** 指向用户的第二人称（英文） */
const ADDRESSEE_RE = /\b(?:you|your)\b/i;

/** 非 ASCII 文本（中文/日文/俄文等，无廉价词表可依赖）；区间取可打印 ASCII 之外 */
const NON_ASCII_RE = /[^ -~]/;

/**
 * 交回控制权的祈使/许可句（cue）：
 * 英文动词表 + 中文本地化词表（中文无廉价词表，本地化补齐同等语义）。
 */
const RESPONSE_CUE_RE =
  /^(?:please\s+)?(?:confirm|reply|choose|pick|decide|advise|answer|approve)\b|^(?:please\s+)?(?:let\s+me\s+know|(?:tell|message|ping)\s+me)\b|^(?:if|once|when)\s+you\s+(?:confirm|approve|agree|allow|okay|ok|give)\b|^(?:请|麻烦|烦请)?\s*(?:确认|回复|选择|决定|告知|告诉|指示|说明)/iu;

/** 行尾问号（中英文） */
const QUESTION_TAIL_RE = /[?？]\s*$/;

/** 句子切分（西文需尾随空白，中文标点直接切） */
const SENTENCE_BREAK_RE = /(?<=[.!?…])\s+|(?<=[。！？])/;

/** 行首连接词（仅在显式指向/许可 cue 前剥离） */
const LEADING_CONNECTIVE_RE =
  /^(?:and|or|so|then|also|otherwise|alternatively|separately|finally)\b,?\s*(?=(?:please\b|let\s+me\s+know\b|(?:tell|message|ping)\s+me\b|(?:if|once|when)\s+you\b))/i;

/** 归一化后的行（保留「是否带显式提问标签」信息） */
interface NormalizedLine {
  /** 归一化正文 */
  text: string;
  /** 是否带显式提问标签 */
  hadPromptLabel: boolean;
}

/** 归一化行：去 markdown 前缀 → 去提问标签 → 去强调 */
function normalizeLine(line: string): NormalizedLine {
  const withoutPrefix = line.trim().replace(MARKDOWN_PREFIX_RE, '').trim();
  const withoutLabel = withoutPrefix.replace(PROMPT_LABEL_RE, '').trim();
  const withoutEmphasis = withoutLabel
    .replace(WRAPPED_EMPHASIS_RE, '$2')
    .replace(INLINE_EMPHASIS_RE, '$2')
    .trim();
  return { text: withoutEmphasis, hadPromptLabel: withoutLabel !== withoutPrefix };
}

/** 是否为「交回控制权」的祈使/许可行 */
function isResponseCueLine(line: string): boolean {
  const candidate = normalizeLine(line)
    .text.replace(/[.!?。！？]+$/, '')
    .replace(LEADING_CONNECTIVE_RE, '')
    .trim();
  return RESPONSE_CUE_RE.test(candidate);
}

/** 是否为问句行（行尾问号 + 问句特征） */
function isQuestionLine(line: string): boolean {
  const candidate = normalizeLine(line);
  if (!QUESTION_TAIL_RE.test(candidate.text)) {
    return false;
  }
  return (
    candidate.hadPromptLabel ||
    QUESTION_PROMPT_RE.test(candidate.text) ||
    CHOICE_CONFIRMATION_RE.test(candidate.text) ||
    USER_DIRECTED_PROMPT_RE.test(candidate.text) ||
    NON_ASCII_RE.test(candidate.text)
  );
}

/** 单个 span 的提问强度 */
function askOf(span: string): AskStrength {
  if (isResponseCueLine(span)) {
    return 'cue';
  }
  if (!isQuestionLine(span)) {
    return 'none';
  }
  const candidate = normalizeLine(span);
  return candidate.hadPromptLabel || ADDRESSEE_RE.test(candidate.text) || NON_ASCII_RE.test(candidate.text)
    ? 'request'
    : 'question';
}

/** 段落收尾的最后两句（遇列表项终止回溯） */
function closingSentences(paragraph: string): string[] {
  const sentences: string[] = [];
  const lines = paragraph.split(/\r?\n/);
  for (let index = lines.length - 1; index >= 0 && sentences.length < 2; index -= 1) {
    const line = lines[index].trim();
    if (OPTION_LINE_RE.test(line)) {
      break;
    }
    const lineSentences = line.split(SENTENCE_BREAK_RE).filter(Boolean);
    sentences.unshift(...lineSentences.slice(sentences.length - 2));
  }
  return sentences;
}

/** 段落收尾的提问强度（cue > request > question > none） */
function closingAsk(paragraph: string): AskStrength {
  const lastLine = paragraph.slice(paragraph.lastIndexOf('\n') + 1).trim();
  const sentences = closingSentences(paragraph);
  const asks = [askOf(lastLine), ...sentences.slice(-1).map(askOf)];
  // info 外文问句无词表可依：两句结构且首句含非 ASCII 字符的疑问句按「明确请求」处理
  const foreignQuestion =
    sentences.length === 2 && NON_ASCII_RE.test(sentences[0]) && isQuestionLine(sentences[0]);
  if (asks.includes('cue')) {
    return 'cue';
  }
  if (foreignQuestion || asks.includes('request')) {
    return 'request';
  }
  return asks.includes('question') ? 'question' : 'none';
}

/**
 * 判定末轮正文是否在等待用户答复：
 * 1. 末段收尾含提问（cue/request/question）→ 等待；
 * 2. 倒数第二段是 cue 且末段是单行非选项行 → 等待（指令未被撤回）；
 * 3. 选项 + 推荐场景（optionCount ≥ 2 且推荐语在侧）→ 等待；
 * 4. 其余（末段为散文陈述 = 自答）→ 不等待。
 */
export function isAwaitingUserAnswer(text: string): boolean {
  if (!text) {
    return false;
  }
  const trimmed = text.trim();
  if (trimmed.length === 0) {
    return false;
  }
  const paragraphs = trimmed.split(/\r?\n\s*\r?\n/);
  const lastParagraph = paragraphs.at(-1)?.trim() ?? '';
  if (closingAsk(lastParagraph) !== 'none') {
    return true;
  }
  // info 末段是单行、非选项行时，前一段的 cue 不被撤回（「请确认」后接「已完成」仍需用户确认）
  const previousParagraph = paragraphs.at(-2)?.trim();
  if (
    previousParagraph &&
    !lastParagraph.includes('\n') &&
    !OPTION_LINE_RE.test(lastParagraph) &&
    closingAsk(previousParagraph) === 'cue'
  ) {
    return true;
  }
  // info 行级倒序：选项行与推荐语意味着「把选择权交回用户」，不视为自答
  const lines = trimmed.split(/\r?\n/);
  let optionCount = 0;
  let hasRecommendation = false;
  for (let index = lines.length - 1; index >= 0; index -= 1) {
    const line = lines[index].trim();
    if (!line) {
      continue;
    }
    if (OPTION_LINE_RE.test(line)) {
      optionCount += 1;
      continue;
    }
    const candidate = normalizeLine(line);
    // info 推荐语与选项同属「交回选择权」信号（推荐语常在选项之后，倒序先遇推荐语）
    if (RECOMMENDATION_RE.test(candidate.text)) {
      hasRecommendation = true;
      continue;
    }
    if (optionCount > 0) {
      if (
        optionCount >= 2 &&
        isQuestionLine(line) &&
        (hasRecommendation || candidate.hadPromptLabel || USER_DIRECTED_PROMPT_RE.test(candidate.text))
      ) {
        return true;
      }
    }
    // info 遇其他散文即停止回溯（自答场景：模型自己回答了上一问）
    break;
  }
  return false;
}
