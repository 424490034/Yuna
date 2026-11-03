// src/main/utils/nodeServer/server/channels/qq/onebot/onebotForwardParser.ts
// info 合并转发消息展开纯核心：节点上限 50 / 字符上限 4000，超限截断（无 IO）

// info 转发节点数量上限
export const FORWARD_MAX_NODES = 50;

// info 展开正文总字符上限
export const FORWARD_MAX_CHARS = 4000;

// info 展开结果
export interface ForwardParseResult {
  // info 展开后的正文
  text: string;
  // info 是否发生截断
  truncated: boolean;
  // info 实际纳入的节点数
  nodeCount: number;
}

// info 宽松对象判别
function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

// info 从节点 content 提取文本：字符串直接用；段数组仅取 text 段
function extractNodeText(content: unknown): string {
  if (typeof content === 'string') {
    return content.trim();
  }
  if (!Array.isArray(content)) {
    return '';
  }
  const parts: string[] = [];
  for (const segment of content) {
    if (isRecord(segment) && segment.type === 'text') {
      const data = isRecord(segment.data) ? segment.data : {};
      if (typeof data.text === 'string') {
        parts.push(data.text);
      }
    }
  }
  return parts.join('').trim();
}

// info 截断说明文案
const TRUNCATED_SUFFIX = '\n[合并转发内容过长，已截断]';

// info 解析转发节点数组并展开为逐条正文；非数组返回 null
export function parseForwardNodes(content: unknown): ForwardParseResult | null {
  if (!Array.isArray(content)) {
    return null;
  }
  const lines: string[] = [];
  let totalChars = 0;
  let truncated = false;
  let nodeCount = 0;
  for (const rawNode of content) {
    if (nodeCount >= FORWARD_MAX_NODES) {
      truncated = true;
      break;
    }
    if (!isRecord(rawNode)) {
      continue;
    }
    const nodeText = extractNodeText(rawNode.content);
    if (!nodeText) {
      continue;
    }
    const sender = typeof rawNode.sender === 'string' ? rawNode.sender.trim() : '';
    const line = sender ? `${sender}: ${nodeText}` : nodeText;
    // info 字符上限检查（含截断说明预留）
    if (totalChars + line.length > FORWARD_MAX_CHARS - TRUNCATED_SUFFIX.length) {
      truncated = true;
      break;
    }
    lines.push(line);
    totalChars += line.length;
    nodeCount += 1;
  }
  if (lines.length === 0) {
    // info 全部节点无效：视为无转发正文
    return { text: '', truncated, nodeCount: 0 };
  }
  return {
    text: lines.join('\n') + (truncated ? TRUNCATED_SUFFIX : ''),
    truncated,
    nodeCount,
  };
}
