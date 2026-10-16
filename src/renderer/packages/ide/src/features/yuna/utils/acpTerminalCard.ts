// info 终端输出卡纯函数：默认收起时的单行摘要与行数
// info 摘要取首条非空行；行数用于决定是否提供展开

// info 首条非空行摘要（无内容返回空串）
export function summarizeTerminalText(text: string): string {
  const lines = text.split(/\r?\n/);
  for (const line of lines) {
    const trimmed = line.trim();
    if (trimmed) {
      return trimmed;
    }
  }
  return '';
}

// info 统计非空行数
export function countTerminalLines(text: string): number {
  return text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0).length;
}

// info 是否应默认收起（多行时收起，单行直接展示）
export function shouldCollapseTerminal(text: string): boolean {
  return countTerminalLines(text) > 1;
}
