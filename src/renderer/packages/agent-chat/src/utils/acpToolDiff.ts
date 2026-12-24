import { createTwoFilesPatch } from 'diff';

// info ACP 工具调用 diff 内容处理：把工具 content 的 diff 项映射为差异侧，供既有差异卡渲染
// info 仅处理 diff 项；纯 diff 工具可直接直出差异卡

// info 工具内容项（结构兼容 ACP tool_call content 的 diff/content 项）
export interface AcpToolContentItem {
  // info 内容类型（diff / content）
  type: string;
  // info 文本内容（content 项）
  text?: string;
  // info 文件路径（diff 项）
  path?: string;
  // info 旧文本（diff 项）
  oldText?: string;
  // info 新文本（diff 项）
  newText?: string;
}

// info 差异侧
export interface AcpDiffSide {
  // info 文件路径
  path: string;
  // info 旧文本
  oldText: string;
  // info 新文本
  newText: string;
}

// info 收集 diff 侧（仅 diff 项且路径非空）
export function collectAcpDiffSides(content?: readonly AcpToolContentItem[]): AcpDiffSide[] {
  if (!content) {
    return [];
  }
  const sides: AcpDiffSide[] = [];
  for (const item of content) {
    if (item.type === 'diff' && typeof item.path === 'string' && item.path) {
      sides.push({ path: item.path, oldText: item.oldText ?? '', newText: item.newText ?? '' });
    }
  }
  return sides;
}

// info 是否为纯 diff 内容（全部为 diff 且至少一项）
export function isOnlyDiffContent(content?: readonly AcpToolContentItem[]): boolean {
  return !!content && content.length > 0 && content.every((item) => item.type === 'diff');
}

// info 差异显示名（取文件名，回退路径或占位）
export function buildDiffDisplayName(path: string): string {
  const name = path.split(/[/\\]/).pop();
  return name || path || 'Unknown file';
}

// info 由旧/新文本生成统一 diff 文本（供既有差异卡渲染），context 控制上下文行数
export function buildUnifiedDiff(
  displayName: string,
  oldText: string,
  newText: string,
  context = 3,
): string {
  return createTwoFilesPatch(displayName, displayName, oldText, newText, '', '', { context });
}
