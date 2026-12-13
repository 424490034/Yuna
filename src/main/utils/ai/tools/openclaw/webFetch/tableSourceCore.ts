/**
 * 表格语义还原：矩形简单表输出 GFM 管道表，含跨行/跨列或复杂内容时保留原始表格结构
 * 纯布局用的表格返回 null，交由上层摊平为文本
 */

/** 表格扫描中间结果 */
interface TableShape {
  rows: Element[][];
  caption: Element | null;
  header: boolean;
  layout: boolean;
  complex: boolean;
}

/** 忽略的标签 */
const SKIPPED_TAGS = new Set(['script', 'style', 'noscript', 'template']);

/** 取元素本地标签名 */
function localName(el: Element): string {
  const raw = el.tagName.toLowerCase();
  const at = raw.indexOf(':');
  return at >= 0 ? raw.slice(at + 1) : raw;
}

/** 是否忽略该元素 */
function isSkipped(el: Element): boolean {
  return SKIPPED_TAGS.has(localName(el));
}

/** 读取 span 属性整数（无法解析返回 null） */
function cellSpan(cell: Element, attr: string): number | null {
  const raw = cell.getAttribute(attr)?.trim();
  if (!raw) return null;
  const value = Number(raw);
  if (!Number.isInteger(value)) return null;
  return attr === 'rowspan' ? Math.min(65534, value) : Math.min(1000, Math.max(1, value));
}

/** 单元格占用的列数 */
function rowWidth(row: Element[]): number {
  return row.reduce((sum, cell) => sum + (cellSpan(cell, 'colspan') ?? 1), 0);
}

/** 单元格是否包含无法内联表达的块级内容 */
function hasBlockContent(cell: Element): boolean {
  const paragraphs = cell.querySelectorAll('p').length;
  if (paragraphs > 1) return true;
  const blocks = cell.querySelectorAll('table,ul,ol,dl,menu,dir,li,dt,dd,pre,blockquote,h1,h2,h3,h4,h5,h6,hr,details,figure');
  return blocks.length > 0;
}

/** 收集行内单元格 */
function scanRow(rowEl: Element, row: Element[], shape: TableShape): void {
  for (const node of Array.from(rowEl.childNodes)) {
    if (node.nodeType === 3) {
      if ((node.nodeValue ?? '').trim()) shape.layout = true;
      continue;
    }
    if (node.nodeType !== 1) continue;
    const el = node as Element;
    if (isSkipped(el)) continue;
    const name = localName(el);
    if (name === 'td' || name === 'th') {
      if (name === 'th') shape.header = true;
      if (hasBlockContent(el)) shape.complex = true;
      row.push(el);
      continue;
    }
    if (name === 'tr' || name === 'table' || name === 'caption') {
      shape.layout = true;
      continue;
    }
    scanRow(el, row, shape);
  }
}

/** 递归收集表格容器内的行 */
function scanTable(container: Element, shape: TableShape): void {
  for (const node of Array.from(container.childNodes)) {
    if (node.nodeType === 3) {
      if ((node.nodeValue ?? '').trim()) shape.layout = true;
      continue;
    }
    if (node.nodeType !== 1) continue;
    const el = node as Element;
    if (isSkipped(el)) continue;
    const name = localName(el);
    if (name === 'tr') {
      const row: Element[] = [];
      scanRow(el, row, shape);
      shape.rows.push(row);
      continue;
    }
    if (name === 'caption') {
      if (!shape.caption) shape.caption = el;
      continue;
    }
    if (name === 'colgroup' || name === 'col') continue;
    if (name === 'td' || name === 'th' || name === 'table' || name === 'caption') {
      shape.layout = true;
      continue;
    }
    scanTable(el, shape);
  }
}

/** 是否拥有指定 role */
function roleIs(el: Element, role: string): boolean {
  return (el.getAttribute('role') ?? '').trim().toLowerCase() === role;
}

/** 规范化单元格文本为单行 */
function cellText(cell: Element): string {
  const text = (cell.textContent ?? '').replace(/\s+/g, ' ').trim();
  return text.replace(/\|/g, '\\|');
}

/** 去除原始 HTML 中的内联事件处理器 */
function stripHandlers(html: string): string {
  return html.replace(/\son[a-z]+\s*=\s*"[^"]*"/gi, '').replace(/\son[a-z]+\s*=\s*'[^']*'/gi, '');
}

/** 解析表格为 Markdown；布局表返回 null */
export function tableToMarkdown(table: Element): string | null {
  const shape: TableShape = { rows: [], caption: null, header: false, layout: false, complex: false };
  scanTable(table, shape);
  const rows = shape.rows.filter((row) => row.length > 0);
  if (rows.length === 0 || shape.layout) {
    return null;
  }
  const columns = Math.max(...rows.map((row) => rowWidth(row)));
  if (columns <= 0) {
    return null;
  }
  // 单单元格满宽行淡化为块级正文
  const fullWidth = (row: Element[]): boolean => {
    if (columns <= 1 || row.length !== 1 || localName(row[0]) !== 'td') return false;
    if (rowWidth(row) === columns) return true;
    return (row[0].getAttribute('colspan') ?? '').trim().endsWith('%');
  };
  const isGrid = roleIs(table, 'grid') || roleIs(table, 'treegrid');
  const layout =
    roleIs(table, 'presentation') ||
    roleIs(table, 'none') ||
    (!shape.header &&
      !shape.caption &&
      !roleIs(table, 'table') &&
      !isGrid &&
      (rows.length < 2 || (columns < 2 && !shape.complex)) &&
      !rows.some((row) => row.some((cell) => (cellSpan(cell, 'rowspan') ?? 1) !== 1)));
  if (layout) {
    return null;
  }
  const start = rows.findIndex((row) => !fullWidth(row));
  const firstReal = start < 0 ? 0 : start;
  const lastReal = rows.length - 1 - [...rows].reverse().findIndex((row) => !fullWidth(row));
  const body = rows.slice(firstReal, lastReal < firstReal ? rows.length : lastReal + 1);
  if (body.length === 0) {
    return null;
  }
  // 交互网格的单条满宽状态单元格属于空态，不当作数据行
  if (isGrid && body.length === 1 && lastReal < rows.length - 1) {
    return null;
  }
  const firstTag = localName(body[0][0]);
  const pipe =
    !shape.complex &&
    body[0].every((cell) => localName(cell) === firstTag) &&
    body.every(
      (row) =>
        row.length === columns &&
        row.every((cell) => (cellSpan(cell, 'colspan') ?? 1) === 1 && (cellSpan(cell, 'rowspan') ?? 1) === 1),
    ) &&
    body.slice(1).every((row) => row.every((cell) => localName(cell) === 'td'));
  if (pipe) {
    const lines: string[] = [];
    body.forEach((row, index) => {
      lines.push(`| ${row.map((cell) => cellText(cell)).join(' | ')} |`);
      if (index === 0) {
        lines.push(`|${' --- |'.repeat(columns)}`);
      }
    });
    return lines.join('\n');
  }
  // 复杂/跨行跨列表格保留原始结构，去掉内联事件
  return `<table>\n${stripHandlers(table.innerHTML)}\n</table>`;
}
