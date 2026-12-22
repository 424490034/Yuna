/**
 * 文档切块：按约 CHUNK_CHARS 字符在自然断点（标题、空行）切块，保留行号，相邻块重复一点上文；Markdown 块带标题路径。
 */

export const CHUNK_CHARS = 1200;
export const CHUNK_MAX = 1800;
const OVERLAP_CHARS = 200;

// 文本块
export interface TextChunk {
  text: string;
  // 1 起始的首尾行号
  line0: number;
  line1: number;
}

// 页块
export interface PageChunk {
  text: string;
  page: number;
}

// 块
interface Block {
  lines: string[];
  start: number;
  // 生效中的 Markdown 标题路径（作为块首行）
  heading: string;
  // 标题从这里开始：不跨它重复上文
  hard: boolean;
}

const HEADING = /^(#{1,6})\s+(.+?)\s*#*\s*$/;

// 按空行（Markdown 还按标题前）把行切成块
function blocksOf(lines: string[], markdown: boolean): Block[] {
  const blocks: Block[] = [];
  const path: string[] = [];
  let cur: Block | null = null;
  let fence = false;
  const close = (): void => {
    if (cur && cur.lines.some((l) => l.trim())) blocks.push(cur);
    cur = null;
  };
  lines.forEach((line, i) => {
    if (markdown && /^\s*(```|~~~)/.test(line)) fence = !fence;
    const h = markdown && !fence ? line.match(HEADING) : null;
    if (h) {
      close();
      const level = h[1].length;
      path.length = level - 1;
      path[level - 1] = h[2];
      cur = {
        lines: [line],
        start: i + 1,
        heading: path.filter(Boolean).slice(0, -1).join(' > '),
        hard: true,
      };
      return;
    }
    if (!line.trim() && !fence) {
      close();
      return;
    }
    cur ??= { lines: [], start: i + 1, heading: path.filter(Boolean).join(' > '), hard: false };
    cur.lines.push(line);
  });
  close();
  return blocks;
}

// 把很长的行切成不超过 max 的片（尽量在空格处）
function cutLine(line: string, max: number): string[] {
  const out: string[] = [];
  let rest = line;
  while (rest.length > max) {
    let at = rest.lastIndexOf(' ', max);
    if (at < max / 2) at = max;
    out.push(rest.slice(0, at));
    rest = rest.slice(at).replace(/^ /, '');
  }
  out.push(rest);
  return out;
}

// 文本文件的块；ext 决定是否把 Markdown 标题算进去
export function chunkText(text: string, ext: string): TextChunk[] {
  const markdown = ['md', 'markdown', 'mdx', 'rst', 'org', 'adoc'].includes(ext);
  const lines = text.replace(/\r\n?/g, '\n').split('\n');
  const chunks: TextChunk[] = [];
  let buf: { line: string; n: number }[] = [];
  let heading = '';
  let size = 0;
  const flush = (): void => {
    if (!buf.some((l) => l.line.trim())) {
      buf = [];
      size = 0;
      return;
    }
    const body = buf.map((l) => l.line).join('\n');
    chunks.push({
      text: heading ? `${heading}\n${body}` : body,
      line0: buf[0].n,
      line1: buf[buf.length - 1].n,
    });
    buf = [];
    size = 0;
  };
  const carry = (prev: { line: string; n: number }[]): void => {
    const keep: { line: string; n: number }[] = [];
    let n = 0;
    for (let i = prev.length - 1; i >= 0 && n + prev[i].line.length <= OVERLAP_CHARS; i -= 1) {
      keep.unshift(prev[i]);
      n += prev[i].line.length + 1;
    }
    if (keep.length === prev.length) return;
    buf = keep;
    size = n;
  };
  for (const b of blocksOf(lines, markdown)) {
    const blockSize = b.lines.reduce((a, l) => a + l.length + 1, 0);
    if (b.hard || (size && size + blockSize > CHUNK_CHARS)) {
      const prev = buf;
      flush();
      if (!b.hard && blockSize <= CHUNK_CHARS) carry(prev);
    }
    if (buf.length === 0) heading = b.heading;
    else if (size) {
      buf.push({ line: '', n: b.start - 1 });
      size += 1;
    }
    for (let j = 0; j < b.lines.length; j += 1) {
      const n = b.start + j;
      for (const piece of cutLine(b.lines[j], CHUNK_MAX)) {
        if (size && size + piece.length > CHUNK_MAX) {
          const prev = buf;
          flush();
          carry(prev);
          heading = b.heading;
        }
        buf.push({ line: piece, n });
        size += piece.length + 1;
      }
    }
  }
  flush();
  return chunks;
}

// PDF 的页块（逐页；超过 CHUNK_MAX 的页按段落切）
export function chunkPages(pages: { page: number; text: string }[]): PageChunk[] {
  const out: PageChunk[] = [];
  for (const p of pages) {
    const t = p.text.trim();
    if (!t || t.startsWith('(no readable text') || t.startsWith('(this page could not')) continue;
    for (const c of chunkText(t, 'txt')) out.push({ text: c.text, page: p.page });
  }
  return out;
}
