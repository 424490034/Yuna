// info 思考标签过滤：渲染前剥离正文内嵌的 <think>/<thinking> 块
// info 覆盖：完整成对的标签、省略开标签的孤立闭合标签、工具调用拼接产生的孤立标签

// info 剥离正文中的思考标签
export function stripThinkTags(content: string): string {
  if (!content || typeof content !== 'string') {
    return content;
  }
  if (!hasThinkTags(content)) {
    return content;
  }
  return (
    content
      // info 步骤1：移除完整 <think>...</think>（标签内允许空白）
      .replace(/<\s*think\s*>([\s\S]*?)<\s*\/\s*think\s*>/gi, '')
      // info 步骤2：移除完整 <thinking>...</thinking>
      .replace(/<\s*thinking\s*>([\s\S]*?)<\s*\/\s*thinking\s*>/gi, '')
      // info 步骤3：省略开标签的场景——内容为首个孤立 </think> 之前的全部文本
      .replace(/^[\s\S]*?<\s*\/\s*think(?:ing)?\s*>/i, '')
      // info 步骤4：移除剩余孤立闭合标签（保留周边内容）
      .replace(/<\s*\/\s*think(?:ing)?\s*>/gi, '')
      // info 步骤5：移除剩余孤立开标签
      .replace(/<\s*think(?:ing)?\s*>/gi, '')
      // info 步骤6：折叠多余空行
      .replace(/\n{3,}/g, '\n\n')
  );
}

// info 是否含思考标签（开/闭，含孤立闭合）
export function hasThinkTags(content: string): boolean {
  if (!content || typeof content !== 'string') {
    return false;
  }
  return /<\s*\/?\s*think(?:ing)?\s*>/i.test(content);
}

// info 过滤消息内容中的思考标签（字符串或含 content 字段的对象）
export function filterMessageContent(content: unknown): unknown {
  if (typeof content === 'string') {
    return hasThinkTags(content) ? stripThinkTags(content) : content;
  }
  if (content && typeof content === 'object' && 'content' in content) {
    const inner = (content as { content: unknown }).content;
    if (typeof inner === 'string' && hasThinkTags(inner)) {
      return { ...(content as Record<string, unknown>), content: stripThinkTags(inner) };
    }
  }
  return content;
}
