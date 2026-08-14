// info dotenv 文件完整解析与渲染（保留注释块/引号/多行值，未改动条目字节级保留）

import { parse as parseWithDotenv } from 'dotenv';

/**
 * 解析 dotenv 内容为有序 key-value Map。
 * 委托真实 dotenv 包——与 CLI 工具读取这些文件时的加载器语义一致：
 * `export KEY=…` 前缀、行内 `# 注释`、引号处理与多行引号值均按官方规则解析。
 * Map 按文件出现顺序保持条目顺序，供 renderDotenvFile 有序重写。
 */
export function parseDotenv(content: string): Map<string, string> {
  return new Map(Object.entries(parseWithDotenv(content)));
}

// 裸值（无引号）会被标准 dotenv 解析器在首个 `#` 截断、丢失首尾空白，
// 内嵌换行时还会按物理行拆分（首行之后全部丢弃）。
// 为避免 CLI 工具读回时值被损坏，以上情况一律加引号。
function needsDotenvQuoting(value: string): boolean {
  return value === '' || /^\s|\s$|[\n\r"'#\\]/.test(value);
}

// dotenv 包在双引号值内只反向展开字面 `\n`/`\r`，不处理 `\\` 与 `\"`，
// 因此注入这些转义会损坏读回值；单引号值则 100% 原样读回，
// 只要值内没有与包裹冲突的单引号，优先用单引号。
// 值含单引号时回退双引号：对 `"` 与字面 `\` 转义以保证整行可解析（key 不丢失），
// 读回值会保留反斜杠——该场景（凭证同时含 `'` 与 `"`/`\`）极为罕见，优先保证可解析性。
function quoteDotenvValue(value: string): string {
  if (!value.includes("'")) return `'${value}'`;
  return `"${value
    .replace(/\\/g, '\\\\')
    .replace(/"/g, '\\"')
    .replace(/\r/g, '\\r')
    .replace(/\n/g, '\\n')}"`;
}

function renderDotenvEntry(key: string, value: string): string {
  return `${key}=${needsDotenvQuoting(value) ? quoteDotenvValue(value) : value}`;
}

/** dotenv 文件的一个块：`KEY=value` 条目（引号值可跨多物理行）或 dotenv 忽略的行（注释/空行/垃圾），原样携带 */
interface DotenvBlock {
  key: string | null;
  lines: string[];
}

// 与 dotenv LINE 正则的 key 半边保持一致（`export ` 前缀、`KEY=` / `KEY: `）
const DOTENV_ENTRY_START = /^\s*(?:export\s+)?([\w.-]+)(?:\s*=|:\s+)(.*)$/;

function hasUnescapedQuote(text: string, quote: string): boolean {
  for (let i = 0; i < text.length; i++) {
    if (text[i] === '\\') i++;
    else if (text[i] === quote) return true;
  }
  return false;
}

/** 将内容按行切分为块：引号值跨多行的条目合并为一个块，其余按单行 */
function splitDotenvBlocks(content: string): DotenvBlock[] {
  const lines = content.split(/\r?\n/);
  if (lines.at(-1) === '') lines.pop();
  const blocks: DotenvBlock[] = [];
  for (let i = 0; i < lines.length; i++) {
    const match = DOTENV_ENTRY_START.exec(lines[i]);
    if (!match) {
      blocks.push({ key: null, lines: [lines[i]] });
      continue;
    }
    const blockLines = [lines[i]];
    const rest = match[2].trimStart();
    const quote = ["'", '"', '`'].includes(rest[0]) ? rest[0] : null;
    if (quote && !hasUnescapedQuote(rest.slice(1), quote)) {
      // 引号值延续到后续行；消费到闭合引号为止
      let closed = false;
      for (let j = i + 1; j < lines.length; j++) {
        blockLines.push(lines[j]);
        if (hasUnescapedQuote(lines[j], quote)) {
          closed = true;
          i = j;
          break;
        }
      }
      // 全程无闭合引号——dotenv 将首行单独读为字面单行值，剩余行留给正常扫描
      if (!closed) blockLines.length = 1;
    }
    // dotenv 自身解析不出该块时降级为原样行
    const key = match[1] in parseWithDotenv(blockLines.join('\n')) ? match[1] : null;
    blocks.push({ key, lines: blockLines });
  }
  return blocks;
}

/**
 * 将 env Map 渲染回文件文本。提供 originalContent 时执行合并重写：
 * 保留 dotenv 忽略的行（注释/空行/不可解析行）与未改动的条目（字节级原样）；
 * 值变化的条目原位重渲染；从 envMap 删除的 key 丢弃所有出现；
 * 新增 key 追加到末尾。
 */
export function renderDotenvFile(envMap: Map<string, string>, originalContent = ''): string {
  const blocks = splitDotenvBlocks(originalContent);
  // dotenv 后出现者胜，仅某 key 的最后一个块具权威性；被遮蔽的重复项原样保留
  const lastBlockByKey = new Map<string, DotenvBlock>();
  for (const block of blocks) {
    if (block.key) lastBlockByKey.set(block.key, block);
  }

  const out: string[] = [];
  for (const block of blocks) {
    if (!block.key) {
      out.push(...block.lines);
    } else if (!envMap.has(block.key)) {
      // 已删除的 key——丢弃所有出现，防止读回时重新浮现
    } else if (
      lastBlockByKey.get(block.key) !== block ||
      parseWithDotenv(block.lines.join('\n'))[block.key] === envMap.get(block.key)
    ) {
      out.push(...block.lines);
    } else {
      out.push(renderDotenvEntry(block.key, envMap.get(block.key) as string));
    }
  }
  for (const [key, value] of envMap) {
    if (!lastBlockByKey.has(key)) out.push(renderDotenvEntry(key, value));
  }
  return `${out.join('\n')}\n`;
}
