// info OpenCode 网关内容锚点提取：按入站协议取 system/instructions/systemInstruction + 首条 user 文本
// info 用于派生稳定会话 id（同一对话稳定、不同对话不同）；纯函数、无状态

// info 入站协议（与本地网关四条路由一致）
export type OpencodeProtocol = 'anthropic' | 'openai' | 'openai-responses' | 'gemini';

/** 安全转对象：非对象（含数组/null）返回空对象 */
export function asRecord(value: unknown): Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

/** 安全转数组：非数组返回空数组 */
function asArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

/** 从 content/parts 提取纯文本（兼容 string / 文本块数组 / { parts } / { text }） */
export function textOfContent(value: unknown): string {
  if (typeof value === 'string') {
    return value;
  }
  if (!Array.isArray(value)) {
    const record = asRecord(value);
    if (Array.isArray(record.parts)) {
      return textOfContent(record.parts);
    }
    return typeof record.text === 'string' ? record.text : '';
  }
  return value
    .map((part) => {
      if (typeof part === 'string') {
        return part;
      }
      const record = asRecord(part);
      if (typeof record.text === 'string') {
        return record.text;
      }
      return typeof record.input_text === 'string' ? record.input_text : '';
    })
    .filter((text) => text.length > 0)
    .join('\n');
}

/** 提取系统提示文本（string / 文本块数组 / { parts } / { content }） */
function textOfSystem(value: unknown): string {
  if (typeof value === 'string') {
    return value;
  }
  if (Array.isArray(value)) {
    return textOfContent(value);
  }
  const record = asRecord(value);
  if (Array.isArray(record.parts)) {
    return textOfContent(record.parts);
  }
  return typeof record.content === 'string' ? record.content : '';
}

/** 提取首条 user 消息文本（遍历 messages/contents/input，取 role==='user' 的首条） */
function firstUserText(items: unknown[]): string {
  for (const item of items) {
    const record = asRecord(item);
    if (record.role !== 'user') {
      continue;
    }
    if (record.content !== undefined) {
      const text = textOfContent(record.content);
      if (text) {
        return text;
      }
    }
    if (record.parts !== undefined) {
      const text = textOfContent(record.parts);
      if (text) {
        return text;
      }
    }
    if (typeof record.text === 'string') {
      return record.text;
    }
  }
  return '';
}

/** 拼接 system/developer 角色消息文本（OpenAI chat 体系系统提示在 messages 内） */
function systemFromMessages(items: unknown[]): string {
  const parts: string[] = [];
  for (const item of items) {
    const record = asRecord(item);
    if (record.role !== 'system' && record.role !== 'developer') {
      continue;
    }
    const text = textOfContent(record.content);
    if (text) {
      parts.push(text);
    }
  }
  return parts.join('\n');
}

/** 合并 system 与首条 user 锚点（两者皆空返回空串，交由兜底处理） */
function joinAnchor(system: string, user: string): string {
  const systemText = system.trim();
  const userText = user.trim();
  if (!systemText && !userText) {
    return '';
  }
  return `${systemText}\n${userText}`;
}

/** 按协议提取内容锚点（system + 首条 user）；无可用文本返回空串 */
export function conversationAnchor(protocol: OpencodeProtocol, body: unknown): string {
  const record = asRecord(body);
  switch (protocol) {
    case 'anthropic': {
      const system = textOfSystem(record.system);
      const user = firstUserText(asArray(record.messages));
      return joinAnchor(system, user);
    }
    case 'openai': {
      const messages = asArray(record.messages);
      const system = textOfSystem(record.system) || systemFromMessages(messages);
      return joinAnchor(system, firstUserText(messages));
    }
    case 'openai-responses': {
      const system = textOfSystem(record.instructions) || textOfSystem(record.system);
      const input = record.input;
      const user = typeof input === 'string' ? input : firstUserText(asArray(input));
      return joinAnchor(system, user);
    }
    case 'gemini': {
      const system =
        textOfSystem(record.systemInstruction) || textOfSystem(record.system_instruction);
      return joinAnchor(system, firstUserText(asArray(record.contents)));
    }
    default:
      return '';
  }
}
