// info 朗读口语化改写纯核心（LLM 支路）：只构建提示词、解析输出与提供可选 LLM 入口，不做 IO
// info 确定性清洗仍由 speechText.toSpeechText 负责，本文件不改其既有行为

/** 待改写文本字符上限（超出截断，防单次提示过大） */
export const SPEECH_REWRITE_MAX_INPUT_CHARS = 4000;

/** 单次改写输出 token 预算 */
export const SPEECH_REWRITE_MAX_OUTPUT_TOKENS = 1024;

/** 改写结果字符上限（超出截断，防模型注水） */
export const SPEECH_REWRITE_MAX_OUTPUT_CHARS = 4000;

/** 改写采样温度（口语化改写追求稳定，取 0） */
export const SPEECH_REWRITE_TEMPERATURE = 0;

/** 语音改写系统提示：把书面回复改写成可朗读的口语 */
export const SPEECH_REWRITE_SYSTEM_PROMPT = [
  '你是朗读稿改写器。把编码助手的书面回复改写成一个人在开发者身边口头讲述时自然说出的口语。',
  '听众是正在工作、只能听不能看的开发者；书面回复仍留在屏幕上。目标是“讲述”，绝不能“念语法”。',
  '只输出要朗读的口语正文：不要 Markdown、不要引号、不要前言、不要舞台提示。',
  '用同事在肩旁做总结的口吻；保留原意、顺序与语气；不添加原文没有的观点、寒暄或内容。',
  '绝不朗读 URL、Markdown/表格语法或分隔符。链接只念标签或站点名（例如“GitHub 上的那个 issue”）。',
  '文件路径只念文件名（说“vocalizer.ts”，不要念成“vocalizer 点 t s”）。',
  '代码块绝不朗读；每段代码换成一个简短从句说明其作用（例如“一个重试请求的小工具”）。若上下文文字已解释清楚就跳过。',
  '短的标识符、参数、命令按原样念（例如“运行 bun check”）；拗口时改写为口语。',
  '数字、版本、符号用自然口语表达：“v1.2”念作“一点二版”；“→”念作“到”；“&”念作“和”；“~5s”念作“大约五秒”。',
  '列表改成连贯句子（“首先、然后、最后”）；绝不逐条念项目符号或编号。',
  '简洁：篇幅不超过原文；压缩套话，绝不注水。',
  '遇到半句话的残缺片段：只转录已有的部分，绝不编造结尾。',
  '纯代码、表格或标记：返回空。',
].join('\n');

/** 包裹代码围栏匹配（整体被 ``` 包裹时剥壳） */
const WRAPPING_FENCE_RE = /^```[^\n]*\n?([\s\S]*?)\n?```$/;

/** 开头常见标签（如“口头版：”“Spoken:”） */
const LEADING_LABEL_RE = /^(?:口头版|口语版|朗读版|逐字稿|spoken(?:\s+version)?|rewrite)\s*[:：]\s*/i;

/** 成对包裹引号映射（仅用于剥离模型多余的整段包裹） */
const WRAPPING_QUOTE_PAIRS: Readonly<Record<string, string>> = {
  '"': '"',
  '“': '”',
  '「': '」',
  '『': '』',
};

/** 改写提示输入 */
export interface SpeechRewritePromptInput {
  /** 待改写的助手回复原文（通常已提取正文） */
  text: string;
  /** 输入字符上限，缺省 SPEECH_REWRITE_MAX_INPUT_CHARS */
  maxChars?: number;
}

/** 改写提示输出 */
export interface SpeechRewritePrompt {
  /** 系统提示 */
  system: string;
  /** 用户提示 */
  prompt: string;
}

/**
 * 构建口语化改写提示词
 * @param input 提示输入
 * @returns 系统与用户提示
 */
export function buildSpeechRewritePrompt(input: SpeechRewritePromptInput): SpeechRewritePrompt {
  const maxChars = input.maxChars ?? SPEECH_REWRITE_MAX_INPUT_CHARS;
  const raw = input.text;
  const truncated = raw.length > maxChars ? raw.slice(0, maxChars) : raw;
  return {
    system: SPEECH_REWRITE_SYSTEM_PROMPT,
    prompt: `请把下面的助手回复改写成可朗读的口语：\n\n${truncated}`,
  };
}

/** 剥离整体包裹的一对引号（仅识别成对引号，避免误伤正文） */
function stripWrappingQuotes(text: string): string {
  const first = text[0];
  if (!first) {
    return text;
  }
  const closing = WRAPPING_QUOTE_PAIRS[first];
  if (!closing || text.length < 2 || text[text.length - 1] !== closing) {
    return text;
  }
  return text.slice(1, -1).trim();
}

/**
 * 解析并清理模型改写输出：剥代码围栏、开头标签与整段包裹引号，折叠空白为单行口语
 * @param raw 模型原始输出
 * @returns 清理后的口语正文；无有效内容时为空串
 */
export function parseSpeechRewriteResult(raw: string): string {
  if (!raw) {
    return '';
  }
  let text = raw.replace(/\r\n?/g, '\n').trim();
  if (!text) {
    return '';
  }
  const fenced = WRAPPING_FENCE_RE.exec(text);
  const inner = fenced?.[1];
  if (inner !== undefined) {
    text = inner.trim();
  }
  text = text.replace(LEADING_LABEL_RE, '').trim();
  text = stripWrappingQuotes(text);
  const collapsed = text.replace(/\s+/g, ' ').trim();
  return collapsed;
}

/** LLM 生成入参 */
export interface SpeechRewriteGenerateInput {
  /** 系统提示 */
  system: string;
  /** 用户提示 */
  prompt: string;
  /** 输出 token 上限 */
  maxOutputTokens: number;
  /** 采样温度 */
  temperature: number;
}

/** LLM 生成函数（生产接入真实模型，测试注入替身） */
export type SpeechRewriteGenerator = (input: SpeechRewriteGenerateInput) => Promise<string>;

/** LLM 改写入口入参 */
export interface SpeechRewriteWithLlmInput {
  /** 待改写的助手回复原文 */
  text: string;
  /** LLM 生成函数（由调用方接入真实模型） */
  generate: SpeechRewriteGenerator;
  /** 输入字符上限，缺省 SPEECH_REWRITE_MAX_INPUT_CHARS */
  maxChars?: number;
  /** 输出 token 上限，缺省 SPEECH_REWRITE_MAX_OUTPUT_TOKENS */
  maxOutputTokens?: number;
  /** 输出字符上限，缺省 SPEECH_REWRITE_MAX_OUTPUT_CHARS */
  maxOutputChars?: number;
}

/**
 * 可选 LLM 改写入口：构建提示、调用注入的生成函数、解析结果
 * 无有效正文、生成失败或空输出时返回 null，由调用方回退到既有确定性清洗
 * @param input 改写入库参
 * @returns 清理后的口语正文；不可用时为 null
 */
export async function rewriteSpeechTextWithLlm(
  input: SpeechRewriteWithLlmInput,
): Promise<string | null> {
  if (!input.text || !input.text.trim()) {
    return null;
  }
  const prompt = buildSpeechRewritePrompt({ text: input.text, maxChars: input.maxChars });
  try {
    const generated = await input.generate({
      ...prompt,
      maxOutputTokens: input.maxOutputTokens ?? SPEECH_REWRITE_MAX_OUTPUT_TOKENS,
      temperature: SPEECH_REWRITE_TEMPERATURE,
    });
    const cleaned = parseSpeechRewriteResult(generated);
    if (!cleaned) {
      return null;
    }
    const limit = input.maxOutputChars ?? SPEECH_REWRITE_MAX_OUTPUT_CHARS;
    return cleaned.slice(0, limit);
  } catch {
    return null;
  }
}
