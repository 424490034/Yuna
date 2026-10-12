/**
 * tinyMessagePreprocess — 小模型输入预处理（洋葱圈纯函数）
 * 小模型会逐字照抄噪声、且只保留长消息头部时会丢失任务意图；
 * 统一管线：剥 ANSI → 去配对 XML 块 → 缩全哈希 → 去围栏代码块 → 头 2/3 尾 1/3 中段截断。
 * 双窗口限幅（原始 262144 / 去围栏后 16384）限制正则退化开销，中段丢弃内容不参与输出。
 */

/** 预处理输出字符上限 */
export const MAX_TINY_MESSAGE_CHARS = 2000;

/** 去码后最小长度（低于此值回退原文，避免纯代码块消息被清空） */
const MIN_STRIPPED_TITLE_CHARS = 12;

/** 围栏代码块（3+ 反引号，含未闭合尾围栏） */
const FENCED_CODE_BLOCK = /```+[\s\S]*?(?:```+|$)/g;

/** SGR ANSI 转义序列（终端粘贴残留的颜色/样式） */
const ESC_CHAR = String.fromCharCode(27);
const ANSI_ESCAPE = new RegExp(`${ESC_CHAR}\\[[0-9;]*m`, 'g');

/** 配对 XML/HTML 块（<user>…</user>、工具信封等） */
const XML_BLOCK = /<([a-zA-Z][\w-]*)(?:\s[^>]*)?>[\s\S]*?<\/\1>/g;

/** 长十六进制串（完整 commit SHA） */
const LONG_HEX_RUN = /\b[0-9a-fA-F]{12,}\b/g;

/** 短哈希保留长度 */
const SHORT_HASH_CHARS = 7;

/** 原始字符单端窗口（限制总工作量，围栏剥离为线性） */
const RAW_SCAN_EDGE_CHARS = 262_144;

/** 去围栏后单端窗口（配对 XML 标签正则在未闭合标签上为二次复杂度） */
const CLEAN_WINDOW_EDGE_CHARS = 16_384;

/** 头尾窗口连接符 */
const WINDOW_SEPARATOR = '\n…\n';

/** 超出两倍窗口时保留两端 edgeChars 字符 */
function windowEdges(message: string, edgeChars: number): string {
  if (message.length <= edgeChars * 2) {
    return message;
  }
  return `${message.slice(0, edgeChars)}${WINDOW_SEPARATOR}${message.slice(-edgeChars)}`;
}

/** 剥离 ANSI 转义 */
export function stripAnsi(message: string): string {
  return message.replace(ANSI_ESCAPE, '');
}

/** 剥离配对 XML/HTML 块（自闭合与孤立标签保留） */
export function stripXmlBlocks(message: string): string {
  return message.replace(XML_BLOCK, ' ');
}

/** 长十六进制串缩为 7 字符短哈希 */
export function shortenHashes(message: string): string {
  return message.replace(LONG_HEX_RUN, (match) => match.slice(0, SHORT_HASH_CHARS));
}

/** 水平空白与多余空行折叠后 trim */
function collapseWhitespace(message: string): string {
  return message
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/**
 * 中段截断：保留头 2/3、尾 1/3，省略标记计入上限（两轮收敛，仅十进制位数会变）
 */
export function truncateTinyMessage(message: string): string {
  if (message.length <= MAX_TINY_MESSAGE_CHARS) {
    return message;
  }
  let omitted = message.length - MAX_TINY_MESSAGE_CHARS;
  let marker = '';
  let headChars = 0;
  let tailChars = 0;
  for (let pass = 0; pass < 2; pass += 1) {
    marker = `\n[… ${omitted} chars omitted …]\n`;
    const keptChars = Math.max(0, MAX_TINY_MESSAGE_CHARS - marker.length);
    headChars = Math.ceil((keptChars * 2) / 3);
    tailChars = keptChars - headChars;
    omitted = message.length - headChars - tailChars;
  }
  marker = `\n[… ${omitted} chars omitted …]\n`;
  return `${message.slice(0, headChars)}${marker}${message.slice(-tailChars)}`;
}

/** 剥离围栏代码块（去空白后过短则回退原文） */
export function stripCodeBlocks(message: string): string {
  const cleaned = collapseWhitespace(message.replace(FENCED_CODE_BLOCK, ' '));
  return cleaned.length >= MIN_STRIPPED_TITLE_CHARS ? cleaned : message;
}

/**
 * 清洗（不限幅）：原始单端窗口 → 剥 ANSI/围栏 → 去围栏后单端窗口 → 去配对 XML 标签 → 缩哈希
 */
export function cleanTinyMessage(message: string): string {
  const fenceStripped = stripCodeBlocks(stripAnsi(windowEdges(message, RAW_SCAN_EDGE_CHARS)));
  return collapseWhitespace(
    shortenHashes(stripXmlBlocks(windowEdges(fenceStripped, CLEAN_WINDOW_EDGE_CHARS))),
  );
}

/** 小模型输入预处理（清洗 + 中段截断） */
export function preprocessTinyMessage(message: string): string {
  return truncateTinyMessage(cleanTinyMessage(message));
}
