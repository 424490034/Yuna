/**
 * Office 文本抽取：读 .docx / .pptx / .xlsx（zip + XML），只要文本，不读图片、批注与母版。
 */
import { hasZipMagic, listZipEntries, readZipEntry } from './zipLite';
import { MAX_PAGE_CHARS, PdfProblem } from './pdfText';

// Office 类型
export type OfficeKind = 'docx' | 'pptx' | 'xlsx';

// 抽取结果
export interface OfficeText {
  kind: OfficeKind;
  text: string;
  // 幻灯片或工作表数
  count?: number;
  // 文本超限提前截断
  cut?: boolean;
}

// 类型显示名
export const OFFICE_NAMES: Record<OfficeKind, string> = {
  docx: 'Word (.docx)',
  pptx: 'PowerPoint (.pptx)',
  xlsx: 'Excel (.xlsx)',
};

// 单个 XML 部分解压上限
const MAX_PART_BYTES = 64 * 1024 * 1024;
// 整个档案解压上限
const MAX_OFFICE_BYTES = 128 * 1024 * 1024;
// 一个文件最多读取的部分数
const MAX_PARTS = 1000;

// 损坏档案错误
const bad = (message: string): PdfProblem => new PdfProblem('damaged', message);

// 老式 OLE2 二进制 Office 的魔数
export function hasOle2Magic(data: Uint8Array): boolean {
  return (
    data.length >= 8 &&
    [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1].every((b, i) => data[i] === b)
  );
}

// 档案读取器（带大小防护）
class Archive {
  private readonly entries: Map<string, { size: number; compressed: number; method: number; offset: number; name: string }>;
  private used = 0;

  constructor(private readonly data: Uint8Array) {
    try {
      this.entries = listZipEntries(data);
    } catch (error) {
      if (error instanceof PdfProblem) throw error;
      throw bad('This file is not a readable Office file (its archive is damaged).');
    }
  }

  has(name: string): boolean {
    return this.entries.has(name);
  }

  // 解出若干命名部分的文本
  read(names: string[]): Map<string, string> {
    const wanted = new Set(names.filter((n) => this.entries.has(n)));
    for (const n of wanted) {
      const size = this.entries.get(n)?.size ?? 0;
      if (size > MAX_PART_BYTES) {
        throw bad(`A part of this Office file is larger than ${MAX_PART_BYTES >> 20} MB unpacked, so it was not read.`);
      }
      this.used += size;
      if (this.used > MAX_OFFICE_BYTES) {
        throw bad(`This Office file is larger than ${MAX_OFFICE_BYTES >> 20} MB unpacked, so it was not read.`);
      }
    }
    const out = new Map<string, string>();
    for (const n of wanted) {
      const bytes = readZipEntry(this.data, this.entries, n);
      if (bytes) out.set(n, decodeXml(bytes));
    }
    return out;
  }
}

// 按 BOM 解码 XML
function decodeXml(bytes: Uint8Array): string {
  if (bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xfe) {
    return new TextDecoder('utf-16le').decode(bytes.subarray(2));
  }
  if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) {
    return new TextDecoder('utf-16be').decode(bytes.subarray(2));
  }
  return new TextDecoder('utf-8').decode(bytes);
}

// XML 实体表
const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };

// 解码字符与内置实体
export function decodeEntities(s: string): string {
  if (!s.includes('&')) return s;
  return s.replace(/&(#x[0-9a-fA-F]{1,6}|#[0-9]{1,7}|[a-zA-Z]+);/g, (whole, body: string) => {
    if (body[0] !== '#') return ENTITIES[body] ?? whole;
    const code = body[1] === 'x' ? parseInt(body.slice(2), 16) : parseInt(body.slice(1), 10);
    if (!Number.isFinite(code) || code > 0x10ffff || (code < 0x20 && code !== 9 && code !== 10 && code !== 13)) {
      return '';
    }
    return String.fromCodePoint(code);
  });
}

// XML 事件
export interface XmlEvents {
  open?(name: string, attrs: (attr: string) => string | undefined): void;
  close?(name: string): void;
  text?(text: string): void;
}

// 去掉命名空间前缀
const localName = (qname: string): string => {
  const colon = qname.indexOf(':');
  return colon < 0 ? qname : qname.slice(colon + 1);
};

// 从起始标签内部取属性值
function attributeOf(tag: string, attr: string): string | undefined {
  const re = /([^\s=/]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
  let byLocal: string | undefined;
  for (let m = re.exec(tag); m; m = re.exec(tag)) {
    const value = decodeEntities(m[2] ?? m[3] ?? '');
    if (m[1] === attr) return value;
    if (byLocal === undefined && localName(m[1]) === attr) byLocal = value;
  }
  return byLocal;
}

// 顺序遍历 XML 报告元素与文本（面向 Office 写出的良构 XML）
export function scanXml(xml: string, events: XmlEvents): void {
  let i = 0;
  const n = xml.length;
  for (;;) {
    const lt = xml.indexOf('<', i);
    if (lt < 0) break;
    if (lt > i && events.text) events.text(decodeEntities(xml.slice(i, lt)));
    if (xml.startsWith('<!--', lt)) {
      const end = xml.indexOf('-->', lt + 4);
      i = end < 0 ? n : end + 3;
    } else if (xml.startsWith('<![CDATA[', lt)) {
      const end = xml.indexOf(']]>', lt + 9);
      events.text?.(xml.slice(lt + 9, end < 0 ? n : end));
      i = end < 0 ? n : end + 3;
    } else if (xml.startsWith('<?', lt)) {
      const end = xml.indexOf('?>', lt + 2);
      i = end < 0 ? n : end + 2;
    } else if (xml.startsWith('<!', lt)) {
      let depth = 0;
      let j = lt + 2;
      for (; j < n; j += 1) {
        const ch = xml[j];
        if (ch === '[') depth += 1;
        else if (ch === ']') depth -= 1;
        else if (ch === '>' && depth <= 0) break;
      }
      i = j + 1;
    } else {
      let j = lt + 1;
      let quote = '';
      for (; j < n; j += 1) {
        const ch = xml[j];
        if (quote) {
          if (ch === quote) quote = '';
        } else if (ch === '"' || ch === "'") quote = ch;
        else if (ch === '>') break;
      }
      if (j >= n) break;
      const inside = xml.slice(lt + 1, j);
      i = j + 1;
      if (inside[0] === '/') {
        events.close?.(localName(inside.slice(1).trim()));
        continue;
      }
      const selfClosing = inside.endsWith('/');
      const body = selfClosing ? inside.slice(0, -1) : inside;
      const space = body.search(/\s/);
      const name = localName(space < 0 ? body : body.slice(0, space));
      if (!name) continue;
      const rest = space < 0 ? '' : body.slice(space);
      events.open?.(name, (attr) => attributeOf(rest, attr));
      if (selfClosing) events.close?.(name);
    }
  }
}

// 按行收集文本并截断超限
class Lines {
  readonly lines: string[] = [];
  private chars = 0;
  cut = false;

  push(line: string): void {
    if (this.cut) return;
    if (this.chars + line.length + 1 > MAX_PAGE_CHARS) {
      this.cut = true;
      return;
    }
    this.lines.push(line);
    this.chars += line.length + 1;
  }

  get full(): boolean {
    return this.cut;
  }
}

// 规整空白
function clean(text: string): string {
  return text
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((l) => l.trimEnd())
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

// Word：段落一行，表格行按 | 连接
function docxText(xml: string, out: Lines): void {
  let inBody = false;
  let fallback = 0;
  let inText = 0;
  const paras: string[] = [];
  const rows: string[][] = [];
  const cells: string[][] = [];
  scanXml(xml, {
    open(name) {
      if (name === 'body') inBody = true;
      if (!inBody) return;
      if (name === 'Fallback') fallback += 1;
      if (fallback) return;
      if (name === 'p') paras.push('');
      else if (name === 't') inText += 1;
      else if (name === 'tab' && paras.length) paras[paras.length - 1] += '\t';
      else if ((name === 'br' || name === 'cr') && paras.length) paras[paras.length - 1] += '\n';
      else if (name === 'tr') rows.push([]);
      else if (name === 'tc') cells.push([]);
    },
    close(name) {
      if (name === 'body') inBody = false;
      if (!inBody) return;
      if (name === 'Fallback') {
        fallback = Math.max(0, fallback - 1);
        return;
      }
      if (fallback) return;
      if (name === 't') inText = Math.max(0, inText - 1);
      else if (name === 'p') {
        const text = paras.pop() ?? '';
        if (cells.length) cells[cells.length - 1].push(text);
        else out.push(text);
      } else if (name === 'tc') {
        const cell = cells.pop();
        if (cell && rows.length) rows[rows.length - 1].push(cell.join(' ').trim());
      } else if (name === 'tr') {
        const row = rows.pop();
        if (!row) return;
        const line = row.join(' | ');
        if (cells.length) cells[cells.length - 1].push(line);
        else out.push(line);
      }
    },
    text(text) {
      if (inBody && !fallback && inText && paras.length) paras[paras.length - 1] += text;
    },
  });
}

// 幻灯片：有文字的段落各一行
function slideText(xml: string, out: Lines): void {
  let para: string | null = null;
  let inText = 0;
  scanXml(xml, {
    open(name) {
      if (name === 'p') para = '';
      else if (name === 't') inText += 1;
      else if (name === 'br' && para !== null) para += '\n';
    },
    close(name) {
      if (name === 't') inText = Math.max(0, inText - 1);
      else if (name === 'p') {
        if (para !== null && para.trim()) out.push(para);
        para = null;
      }
    },
    text(text) {
      if (inText && para !== null) para += text;
    },
  });
}

// 共享字符串表
function sharedStrings(xml: string): string[] {
  const out: string[] = [];
  let current: string | null = null;
  let inText = 0;
  let phonetic = 0;
  scanXml(xml, {
    open(name) {
      if (name === 'si') current = '';
      else if (name === 'rPh') phonetic += 1;
      else if (name === 't') inText += 1;
    },
    close(name) {
      if (name === 'si') {
        if (current !== null) out.push(current);
        current = null;
      } else if (name === 'rPh') phonetic = Math.max(0, phonetic - 1);
      else if (name === 't') inText = Math.max(0, inText - 1);
    },
    text(text) {
      if (inText && !phonetic && current !== null) current += text;
    },
  });
  return out;
}

// 单元格引用里的 0 起始列号
function columnOf(ref: string | undefined): number {
  const m = /^([A-Za-z]{1,3})\d+$/.exec(ref ?? '');
  if (!m) return -1;
  let col = 0;
  for (const ch of m[1].toUpperCase()) col = col * 26 + (ch.charCodeAt(0) - 64);
  return col - 1;
}

// 工作表：有值的行各一行
function sheetText(xml: string, shared: string[], out: Lines): void {
  let row: string[] | null = null;
  let cellType = '';
  let cellCol = -1;
  let value: string | null = null;
  let inValue = false;
  let inInline = 0;
  scanXml(xml, {
    open(name, attrs) {
      if (name === 'row') row = [];
      else if (name === 'c' && row) {
        cellType = attrs('t') ?? '';
        cellCol = columnOf(attrs('r'));
        value = null;
      } else if (name === 'v') {
        inValue = true;
        value = '';
      } else if (name === 'is') {
        inInline += 1;
        value = '';
      }
    },
    close(name) {
      if (name === 'v') inValue = false;
      else if (name === 'is') inInline = Math.max(0, inInline - 1);
      else if (name === 'c' && row) {
        let text = value ?? '';
        if (cellType === 's') {
          const at = /^\d+$/.test(text) ? Number(text) : -1;
          text = at >= 0 && at < shared.length ? shared[at] : '';
        } else if (cellType === 'b') text = text === '1' ? 'TRUE' : 'FALSE';
        if (cellCol > row.length && cellCol - row.length <= 256) {
          while (row.length < cellCol) row.push('');
        }
        row.push(text);
        value = null;
      } else if (name === 'row') {
        if (row && row.some((c) => c !== '') && !out.full) out.push(row.join(' | '));
        row = null;
      }
    },
    text(text) {
      if ((inValue || inInline) && value !== null) value += text;
    },
  });
}

// 相对部分目录解析关系目标
function resolveTarget(base: string, target: string): string {
  const t = target.replace(/\\/g, '/');
  const parts = (t.startsWith('/') ? t.slice(1) : base + t).split('/');
  const out: string[] = [];
  for (const p of parts) {
    if (p === '' || p === '.') continue;
    if (p === '..') {
      if (!out.length) return '';
      out.pop();
    } else out.push(p);
  }
  return out.join('/');
}

// 主文档按顺序列出的部分（幻灯片 / 工作表）
function listedParts(main: string, rels: string, base: string, listTag: string, itemTag: string): [string, string][] {
  const targets = new Map<string, string>();
  scanXml(rels, {
    open(name, attrs) {
      if (name !== 'Relationship' || (attrs('TargetMode') ?? '').toLowerCase() === 'external') return;
      const id = attrs('Id');
      if (id) targets.set(id, attrs('Target') ?? '');
    },
  });
  const out: [string, string][] = [];
  let inList = false;
  scanXml(main, {
    open(name, attrs) {
      if (name === listTag) inList = true;
      else if (inList && name === itemTag && out.length < MAX_PARTS) {
        const target = targets.get(attrs('r:id') ?? '');
        const p = target ? resolveTarget(base, target) : '';
        if (p) out.push([attrs('name') ?? '', p]);
      }
    },
    close(name) {
      if (name === listTag) inList = false;
    },
  });
  return out;
}

// 判断 zip 档案是哪种 Office；其他 zip 返回 null
export function officeKindOf(data: Uint8Array): OfficeKind | null {
  if (!hasZipMagic(data)) return null;
  try {
    const entries = listZipEntries(data);
    if (entries.has('word/document.xml')) return 'docx';
    if (entries.has('ppt/presentation.xml')) return 'pptx';
    if (entries.has('xl/workbook.xml')) return 'xlsx';
  } catch {
    return null;
  }
  return null;
}

// 读取 Office 文本；其他类型或损坏档案抛出 PdfProblem
export function readOffice(data: Uint8Array): OfficeText {
  if (hasOle2Magic(data)) {
    throw bad('This is an old Word, Excel or PowerPoint file (.doc, .xls, .ppt). Save it as .docx, .xlsx or .pptx to have it read.');
  }
  if (!hasZipMagic(data)) throw bad('This file is not a Word, PowerPoint or Excel file.');
  const zip = new Archive(data);
  const out = new Lines();
  if (zip.has('word/document.xml')) {
    docxText(zip.read(['word/document.xml']).get('word/document.xml') ?? '', out);
    return { kind: 'docx', text: clean(out.lines.join('\n')), ...(out.cut ? { cut: true } : {}) };
  }
  if (zip.has('ppt/presentation.xml')) {
    const main = zip.read(['ppt/presentation.xml', 'ppt/_rels/presentation.xml.rels']);
    const slides = listedParts(
      main.get('ppt/presentation.xml') ?? '',
      main.get('ppt/_rels/presentation.xml.rels') ?? '',
      'ppt/',
      'sldIdLst',
      'sldId',
    );
    const parts = zip.read(slides.map(([, p]) => p));
    slides.forEach(([, p], i) => {
      if (out.full) return;
      if (i) out.push('');
      out.push(`[slide ${i + 1}]`);
      slideText(parts.get(p) ?? '', out);
    });
    return { kind: 'pptx', text: clean(out.lines.join('\n')), count: slides.length, ...(out.cut ? { cut: true } : {}) };
  }
  if (zip.has('xl/workbook.xml')) {
    const main = zip.read(['xl/workbook.xml', 'xl/_rels/workbook.xml.rels', 'xl/sharedStrings.xml']);
    const sheets = listedParts(
      main.get('xl/workbook.xml') ?? '',
      main.get('xl/_rels/workbook.xml.rels') ?? '',
      'xl/',
      'sheets',
      'sheet',
    );
    const shared = sharedStrings(main.get('xl/sharedStrings.xml') ?? '');
    const parts = zip.read(sheets.map(([, p]) => p));
    sheets.forEach(([name, p], i) => {
      if (out.full) return;
      if (i) out.push('');
      out.push(`[sheet ${name || i + 1}]`);
      sheetText(parts.get(p) ?? '', shared, out);
    });
    return { kind: 'xlsx', text: clean(out.lines.join('\n')), count: sheets.length, ...(out.cut ? { cut: true } : {}) };
  }
  throw bad('This zip file is not a Word, PowerPoint or Excel file.');
}
