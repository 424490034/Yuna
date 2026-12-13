/**
 * stepSummaryCore — 工具步一行摘要的提示词与清洗。
 *
 * 说明：
 * - 由小模型（辅助摘要角色）把工具步摘要写成一行纯文本；
 * - 本模块只做纯函数清洗（去 markdown/引号/句号、截断），便于 TDD 与复用；
 * - 失败/超时/无模型时由上层静默丢弃，不阻塞主流。
 */

/** 摘要最长字符宽度（按 UTF-16 单元），提示词要求约 12 个词。 */
export const STEP_CAPTION_MAX_WIDTH = 120;

/** 摘要前置标记：区分正文，用于 UI 着色。 */
export const STEP_SUMMARY_MARKER = '›';

/** 摘要最大输出 token 预算（约 20 token，留足余量）。 */
export const STEP_SUMMARY_MAX_OUTPUT_TOKENS = 256;

/** 摘要请求超时（毫秒）：超时即放弃，避免拖住回合。 */
export const STEP_SUMMARY_TIMEOUT_MS = 15_000;

/** 摘要系统提示词：要求一行、纯文本、不叙述过程、不复述工具名。 */
export const STEP_SUMMARY_SYSTEM_PROMPT = [
  '你是编码助手记录中一步工作的简注者，读者是快速浏览对话记录的人。',
  '你会收到一步工作的记录：助手说的话，以及每次工具调用及其结果。',
  '读者已经看到工具名和用途；你只需补一句这步工作的结果、发现或改动。',
  '只输出一行、最多约 12 个词、纯文本，不要 markdown、不要引号、不要句末句号。',
  '以结果开头并点名具体的文件、测试、命令、错误或数字。',
  '不要复述调用的用途，也不要直呼工具名（如“运行命令”“读取文件”）。',
  '若调用失败，按结果说明失败原因；若只是启动或等待，说明现在在运行或仍待定。',
].join('\n');

/** 取前 n 个 UTF-16 单元；若截断会切断代理对则少取一个。 */
export function safeCaptionHead(text: string, n: number): string {
  if (text.length <= n) {
    return text;
  }
  const code = text.charCodeAt(n - 1);
  return text.slice(0, code >= 0xd800 && code <= 0xdbff ? n - 1 : n);
}

/** 末尾单个句号及其两侧空白（省略号末点不算）。 */
const FINAL_PERIOD_RE = /\s*(?<!\.)\.?\s*$/;

/**
 * 把小模型回复清洗成一行摘要：
 * 取首个非空行，去列表符号、`Summary:`/`Caption:` 前缀、包裹引号、末尾句号，压缩空白，
 * 超过 {@link STEP_CAPTION_MAX_WIDTH} 用省略号截断（不切断代理对）。无内容返回 undefined。
 */
export function normalizeStepCaption(reply: string): string | undefined {
  const line = reply
    .split('\n')
    .map((text) => text.trim())
    .find((text) => text.length > 0);
  if (!line) {
    return undefined;
  }
  const cleaned = line
    .replace(/^(?:[-*?>#]+(?:\s+|$))+/, '')
    .replace(/^(?:summary|caption)\s*:\s*/i, '')
    .replace(FINAL_PERIOD_RE, '')
    .replace(/^["'`「」『』“”‘’]+|["'`「」『』“”‘’]+$/g, '')
    .replace(FINAL_PERIOD_RE, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned) {
    return undefined;
  }
  return cleaned.length <= STEP_CAPTION_MAX_WIDTH
    ? cleaned
    : `${safeCaptionHead(cleaned, STEP_CAPTION_MAX_WIDTH - 1)}…`;
}
