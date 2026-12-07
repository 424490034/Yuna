/**
 * threadTitleCore — 线程自动命名纯核心（洋葱圈 Core 层）
 * 线程标题生成语义：模型生成标题 + 解析归一 + 截断兜底。
 * LLM 调用由 Service 层完成，本模块只做提示词与解析。
 */

/** 标题长度上限 */
export const THREAD_TITLE_MAX_CHARS = 30;

/** 标题生成 system prompt（简洁、无标点收尾、引号剥离由解析层处理） */
export const THREAD_TITLE_SYSTEM_PROMPT =
  '你是对话标题生成器。根据对话内容输出一个简短中文标题：' +
  `不超过 ${THREAD_TITLE_MAX_CHARS} 字，概括核心任务或主题，` +
  '不要标点符号结尾，不要引号，不要前缀（如「关于」「标题：」）。若只是寒暄问候，只输出 NONE。只输出标题本身。';

/** 从模型返回文本解析标题（JSON 形态兜底 + 剥代码围栏/引号/前缀，取首行，截断兜底） */
export function parseGeneratedThreadTitle(raw: string): string | null {
  let text = String(raw ?? '').trim();
  if (!text) {
    return null;
  }
  // info 剥离 markdown 代码围栏
  const fenced = /```(?:\w*)\n([\s\S]*?)```/.exec(text);
  if (fenced) {
    text = fenced[1].trim();
  }
  if (text.startsWith('{') && text.endsWith('}')) {
    try {
      const parsed = JSON.parse(text) as { title?: unknown };
      const jsonTitle = typeof parsed.title === 'string' ? parsed.title.trim() : '';
      if (jsonTitle) {
        text = jsonTitle;
      }
    } catch {
      /* 非 JSON 透传走行解析 */
    }
  }
  // info 取首个非空行
  const firstLine = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .find((l) => l.length > 0);
  if (!firstLine) {
    return null;
  }
  // info 剥离常见前缀与包裹引号
  const stripped = firstLine
    .replace(/^标题[:：]?\s*/i, '')
    .replace(/^["'「『]|["'」』]$/g, '')
    .trim();
  if (!stripped) {
    return null;
  }
  if (stripped.replace(/[.。!！\s]+$/g, '').toUpperCase() === 'NONE') {
    return null;
  }
  return truncateThreadTitle(stripped);
}

/** 截断兜底（超长加省略号） */
export function truncateThreadTitle(title: string): string {
  const normalized = title.replace(/\s+/g, ' ').trim();
  if (!normalized) {
    return '';
  }
  return normalized.length > THREAD_TITLE_MAX_CHARS
    ? `${normalized.slice(0, THREAD_TITLE_MAX_CHARS)}…`
    : normalized;
}

/**
 * 标题生成用户 prompt 构造（首条用户消息摘要驱动）
 * @param userText 首条用户消息文本
 * @param assistantPreview 助手首答预览（可选，提升命名质量）
 * @param closingInstruction 结尾引导文案（可选，默认内置文案；目录覆盖由 Service 层注入）
 */
export function buildThreadTitlePrompt(
  userText: string,
  assistantPreview?: string,
  closingInstruction: string = '请生成对话标题。',
): string {
  const user = userText.replace(/\s+/g, ' ').trim().slice(0, 500);
  const assistant = (assistantPreview ?? '').replace(/\s+/g, ' ').trim().slice(0, 300);
  return (
    `【用户请求】\n${user || '（无文本）'}\n\n` +
    (assistant ? `【助手回复开头】\n${assistant}\n\n` : '') +
    closingInstruction
  );
}
