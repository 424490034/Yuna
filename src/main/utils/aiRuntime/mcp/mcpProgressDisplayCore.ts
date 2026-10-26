/**
 * mcpProgressDisplayCore — MCP 进度展示文案纯核心
 *
 * 展示约束：
 * - home 目录路径缩写为 ~，避免长用户路径撑爆单行展示；
 * - 行宽上限截断，超出部分以省略号收尾；
 * - 有 total 时 progress/total 计数以括号后缀保留可见（消息先按剩余宽度截断）；
 * - 仅处理展示文案字段，不改动进度载荷其余结构。
 */

/** 默认展示宽度上限（单元格数） */
export const MCP_PROGRESS_MAX_WIDTH = 200;

/** 判断码位是否为宽字符（CJK/全角区段按 2 个单元格计） */
function isWideCodePoint(code: number): boolean {
  return (
    (code >= 0x1100 && code <= 0x115f) ||
    (code >= 0x2e80 && code <= 0xa4cf) ||
    (code >= 0xac00 && code <= 0xd7a3) ||
    (code >= 0xf900 && code <= 0xfaff) ||
    (code >= 0xfe30 && code <= 0xfe4f) ||
    (code >= 0xff00 && code <= 0xff60) ||
    (code >= 0xffe0 && code <= 0xffe6) ||
    (code >= 0x20000 && code <= 0x3fffd)
  );
}

/** 展示宽度测量：宽字符按 2，其余按 1 */
export function measureDisplayWidth(text: string): number {
  let width = 0;
  for (const char of text) {
    const code = char.codePointAt(0) ?? 0;
    width += isWideCodePoint(code) ? 2 : 1;
  }
  return width;
}

/**
 * 按展示宽度截断，超宽补省略号（省略号占 1 个单元格预算）
 *
 * @param text 原始文本
 * @param maxWidth 宽度上限（<=0 返回空串）
 */
export function truncateByDisplayWidth(text: string, maxWidth: number): string {
  if (maxWidth <= 0) return '';
  if (measureDisplayWidth(text) <= maxWidth) return text;
  const budget = maxWidth - 1;
  let width = 0;
  let result = '';
  for (const char of text) {
    const charWidth = isWideCodePoint(char.codePointAt(0) ?? 0) ? 2 : 1;
    if (width + charWidth > budget) break;
    result += char;
    width += charWidth;
  }
  return `${result}…`;
}

/**
 * home 目录路径缩写：文本中 home 目录出现处替换为 ~（大小写不敏感，兼容 Windows 路径）
 * home 为根路径或空时不替换，防误伤路径分隔符
 */
export function abbreviateHomePath(input: {
  // info 原始文本
  text: string;
  // info 用户 home 目录绝对路径
  homeDir: string;
}): string {
  const home = input.homeDir.trim();
  if (home.length <= 1) return input.text;
  // info 正则转义后大小写不敏感全局替换
  const escaped = home.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return input.text.replace(new RegExp(escaped, 'gi'), '~');
}

/** 进度文案格式化入参 */
export interface McpProgressTextFormatInput {
  // info 服务端原始进度值
  progress: number;
  // info 服务端声明的总量（缺失时计数退化为裸进度值）
  total?: number;
  // info 服务端进度消息（可缺失）
  message?: string;
  // info 展示宽度上限（缺省 200）
  maxWidth?: number;
  // info 用户 home 目录（缺省不做缩写）
  homeDir?: string;
}

/**
 * 进度展示文案格式化：home 缩写 + 多行折叠 + 行宽截断（计数后缀保可见）
 *
 * @param input 进度值、消息与展示约束
 */
export function formatMcpProgressText(input: McpProgressTextFormatInput): string {
  const maxWidth = input.maxWidth ?? MCP_PROGRESS_MAX_WIDTH;
  const amount = input.total !== undefined ? `${input.progress}/${input.total}` : `${input.progress}`;
  const rawMessage = typeof input.message === 'string' ? input.message : '';
  // info 无消息时仅展示进度计数
  if (rawMessage.trim() === '') {
    return truncateByDisplayWidth(amount, maxWidth);
  }
  // info 展示文案预处理：多行折叠单行 + home 路径缩写
  const flattened = rawMessage.replace(/\r?\n+/g, ' ').trim();
  const message = input.homeDir ? abbreviateHomePath({ text: flattened, homeDir: input.homeDir }) : flattened;
  // info 无 total 时计数为不可解释的裸值，仅展示消息
  if (input.total === undefined) {
    return truncateByDisplayWidth(message, maxWidth);
  }
  // info 有 total 时保住 progress/total 计数可见：消息先按剩余宽度截断
  const suffix = ` (${amount})`;
  const budget = maxWidth - measureDisplayWidth(suffix);
  if (budget <= 0) {
    return truncateByDisplayWidth(amount, maxWidth);
  }
  return `${truncateByDisplayWidth(message, budget)}${suffix}`;
}
