// info 工具内容格式化工具 — 将工具调用参数与结果格式化为带语言标注的代码块
// info 供 messageThoughtChain / SubagentBlock 等思考链渲染共用，与 messageExtractors（提取）职责分离

// info 工具内容最大字符数 — 超出截断并追加提示，避免撑爆 ThoughtChain 节点
const TOOL_CONTENT_MAX_LENGTH = 2000;

// info 包裹代码块，超长内容截断并追加长度提示
function wrapCodeBlock(lang: string, code: string): string {
  if (code.length <= TOOL_CONTENT_MAX_LENGTH) {
    return `\`\`\`${lang}\n${code}\n\`\`\``;
  }

  // info 截断并追加提示，让用户知道内容被裁剪
  const truncated = code.slice(0, TOOL_CONTENT_MAX_LENGTH);
  return `\`\`\`${lang}\n${truncated}\n\`\`\`\n\n*内容过长已截断，共 ${code.length} 字符*`;
}

// info 格式化工具调用参数为 JSON 代码块（带语言标注便于高亮）
export const formatToolCallContent = (args: Record<string, unknown>): string => {
  return wrapCodeBlock('json', JSON.stringify(args, null, 2));
};

// info 格式化工具结果 — 自动推断语言、美化 JSON、错误标红、超长截断
export const formatToolResultContent = (
  result: string,
  isError?: boolean,
): string => {
  // info 错误结果用 diff 语法标红展示
  if (isError) {
    const formatted = result
      .split('\n')
      .map((line) => `- ${line}`)
      .join('\n');
    return wrapCodeBlock('diff', formatted);
  }

  // info 尝试解析为 JSON 并美化（仅对疑似 JSON 内容）
  const trimmed = result.trim();
  if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
    try {
      const parsed = JSON.parse(trimmed);
      return wrapCodeBlock('json', JSON.stringify(parsed, null, 2));
    } catch {
      // info 非合法 JSON，按纯文本展示
    }
  }

  return wrapCodeBlock('text', result);
};
