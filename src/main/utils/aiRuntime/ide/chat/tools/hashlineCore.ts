/**
 * hashlineCore — 行锚 + 内容哈希的编辑协议
 * 编辑载荷以 `[path#TAG]` 段头携带读入时的全文内容标签；落盘前比对当前全文哈希，
 * 不等（文件在 read 与 edit 之间被改动）则拒绝编辑并回传补救话术：
 * 同会话内改动用本次 edit 响应里的新段头；跨会话/自造标签一律要求重新 read。
 * 另提供裸行号引用的解析与越界校验。
 */

/** 段头内容示例（用于错误话术中的格式示范） */
export const HL_FILE_HASH_EXAMPLES = ['A1B2', '0F3C'] as const;

/** 段头正则：`[path#TAG]`（path 不含 `]` `[` 换行 `#`） */
const HASHLINE_HEADER_RE = /^\s*\[([^\][\n#]+)#([0-9A-Fa-f]{4})\]/;

/** 裸行号引用正则（可带 `>`/`+`/`-`/`*` 装饰前缀） */
const LINE_REF_RE = /^\s*[>+*]*\s*(\d+)(?::.*)?\s*$/;

/** 编辑协议错误（解析/校验失败） */
export class EditProtocolError extends Error {
  /** 错误分类（模型可编程识别的最小集） */
  errorKind: EditErrorKind;

  constructor(message: string, errorKind: EditErrorKind = 'unknown') {
    super(message);
    this.name = 'EditProtocolError';
    this.errorKind = errorKind;
  }
}

/** edit 错误分类最小集（结构化标识；话术保持模型可读） */
export type EditErrorKind =
  | 'missing_tag'
  | 'stale_tag'
  | 'out_of_range'
  | 'no_match'
  | 'out_of_order'
  | 'non_prefixed_body'
  | 'empty_range'
  | 'unknown';

/** 1 基行锚 */
export interface Anchor {
  line: number;
}

/** `A-B` 闭区间行范围 */
export interface ParsedRange {
  start: Anchor;
  end: Anchor;
}

/** 插入落点 */
export type Cursor =
  | { kind: 'bof' }
  | { kind: 'eof' }
  | { kind: 'before'; anchor: Anchor }
  | { kind: 'after'; anchor: Anchor };

/** 解析出的段头 */
export interface HashlineHeader {
  /** 目标路径（段头原文） */
  path: string;
  /** 内容标签 */
  tag: string;
}

/** 从首行解析段头；非段头返回 null */
export function parseHashlineHeader(line: string): HashlineHeader | null {
  const captures = HASHLINE_HEADER_RE.exec(line);
  if (!captures) {
    return null;
  }
  return { path: captures[1].trim(), tag: captures[2].trim() };
}

/** 要求裸行号引用的标准形状（错误话术） */
export function formatFullAnchorRequirement(received?: string): string {
  const suffix = received === undefined ? '' : ` Received ${JSON.stringify(received)}.`;
  return `a bare line number from read/search output plus the section header content-hash tag (for example [src/foo.ts#${HL_FILE_HASH_EXAMPLES[0]}] and line "160")${suffix}`;
}

/** 解析装饰过的裸行号引用 */
export function parseLineRef(reference: string): number {
  const captures = LINE_REF_RE.exec(reference);
  const line = captures ? Number.parseInt(captures[1], 10) : Number.NaN;
  if (!Number.isInteger(line)) {
    throw new EditProtocolError(
      `Invalid line reference. Expected ${formatFullAnchorRequirement(reference)}.`,
    );
  }
  if (line < 1) {
    throw new EditProtocolError(`Line number must be >= 1, got ${line} in "${reference}".`);
  }
  return line;
}

/** 校验行引用落在目标文件行数内 */
export function validateLineRef(line: number, totalLines: number): void {
  if (!Number.isInteger(line) || line < 1 || line > totalLines) {
    throw new EditProtocolError(
      `Line ${line} does not exist (file has ${totalLines} lines)`,
    );
  }
}

/** 范围操作头正则：`PUT N.=M:`（可选缩进；结束行必须为数字） */
export const RANGE_PUT_OP_RE = /^\s*PUT (\d+)\.=(\d+):?\s*$/;

/** 解析出的范围操作 */
export interface RangePutOp {
  /** 闭区间起始行（1 基，含） */
  start: number;
  /** 闭区间结束行（1 基，含） */
  end: number;
  /** 替换体行（剥除 `+` 前缀后） */
  bodyLines: string[];
}

/** 解析 `PUT N.=M:` 范围操作头；非范围操作返回 null（交给既有单行锚链路） */
export function parseRangePutOp(header: string, bodyLines?: string[]): RangePutOp | null {
  const captures = RANGE_PUT_OP_RE.exec(header);
  if (!captures) {
    return null;
  }
  const start = Number.parseInt(captures[1], 10);
  const end = Number.parseInt(captures[2], 10);
  if (start < 1) {
    throw new EditProtocolError(`Invalid range start ${start} (must be >= 1)`, 'out_of_range');
  }
  if (end < start) {
    throw new EditProtocolError(
      `Inverted range ${start}.=${end}: The value after .= must be greater than or equal to the value before it. Use PUT ${end}.=${start}: instead.`,
      'out_of_order',
    );
  }
  const stripped: string[] = [];
  for (const line of bodyLines ?? []) {
    if (line.startsWith('+')) {
      stripped.push(line.slice(1));
    } else if (line === '') {
      stripped.push('');
    } else {
      throw new EditProtocolError(
        `Range PUT body lines must start with "+" (got ${JSON.stringify(line)}). Prefix each payload line with a single "+"`,
        'non_prefixed_body',
      );
    }
  }
  return { start, end, bodyLines: stripped };
}

/** 段头校验所需的上下文 */
export interface MismatchDetails {
  /** 目标路径 */
  path?: string;
  /** 段头携带（期望）的标签 */
  expectedTag: string;
  /** 当前全文实际标签 */
  actualTag: string;
  /** 期望标签是否为本会话签发过 */
  hashRecognized: boolean;
  /** 本会话已为这些绝对路径签发过该标签 */
  tagOriginPaths?: string[];
  /** 锚点行（用于上下文片段） */
  anchorLines?: number[];
  /** 当前全文行 */
  fileLines?: string[];
}

/** 生成模型可读的段头不匹配诊断话术 */
export function formatMismatchMessage(details: MismatchDetails): string {
  const path = details.path === undefined ? '' : ` for ${details.path}`;
  const lines: string[] = [];
  if (details.hashRecognized) {
    lines.push(`Edit rejected${path}: file changed between read and edit.`);
    lines.push(
      `Section is bound to #${details.expectedTag}, but the current file hashes to #${details.actualTag}. ` +
        `If a prior edit in this session modified this file, copy the [path#newhash] header from that edit's response; ` +
        `otherwise re-read the file with \`read\` to refresh the tag before retrying.`,
    );
  } else {
    lines.push(`Edit rejected${path}: hash #${details.expectedTag} is not from this session.`);
    for (const origin of details.tagOriginPaths ?? []) {
      lines.push(`Hash #${details.expectedTag} was issued in this session for ${origin}.`);
    }
    lines.push(
      `The current file hashes to #${details.actualTag}. Re-read the file with \`read\` to copy a current ` +
        `[path#tag] header — never invent the tag and never reuse one from a prior session.`,
    );
  }
  const context = formatAnchoredContext(details.anchorLines ?? [], details.fileLines ?? []);
  if (context.length > 0) {
    lines.push('');
    lines.push(...context);
  }
  return lines.join('\n');
}

/** 渲染锚点附近的上下文行（`>` 标注命中行） */
export function formatAnchoredContext(anchorLines: readonly number[], fileLines: readonly string[]): string[] {
  const out: string[] = [];
  const anchors = new Set(anchorLines);
  for (const anchor of anchorLines) {
    const from = Math.max(1, anchor - 2);
    const to = Math.min(fileLines.length, anchor + 2);
    for (let line = from; line <= to; line += 1) {
      const marker = anchors.has(line) ? '>' : ' ';
      out.push(`${marker} ${line}: ${fileLines[line - 1] ?? ''}`);
    }
    out.push('');
  }
  if (out.length > 0) {
    out.pop();
  }
  return out;
}

/** 段头校验结果 */
export type HashlineVerify =
  | { ok: true; header: HashlineHeader }
  | { ok: false; message: string };

/** 段头校验入参 */
export interface HashlineVerifyArgs {
  /** 编辑载荷首行（段头行） */
  headerLine: string;
  /** 当前全文实际标签 */
  actualTag: string;
  /** 本会话签发过的标签集合（据此区分「文件已变」与「标签非本会话」） */
  sessionTags?: ReadonlySet<string>;
  /** 标签 → 本会话为其签发过的绝对路径（补救话术中的来源提示） */
  tagOriginPaths?: ReadonlyMap<string, readonly string[]>;
  /** 锚点行（可选，用于失败上下文） */
  anchorLines?: number[];
  /** 当前全文行（可选） */
  fileLines?: string[];
}

/**
 * 落盘前校验：解析段头并比对全文标签。标签等于当前实际标签即放行；
 * 否则拒绝并按成因回传不同补救话术（本会话签发过 → 文件已变；否则 → 标签非本会话）。
 */
export function verifyHashlineSection(args: HashlineVerifyArgs): HashlineVerify {
  const header = parseHashlineHeader(args.headerLine);
  if (!header) {
    return {
      ok: false,
      message: `Edit rejected: missing section header. Expected ${formatFullAnchorRequirement(args.headerLine)}.`,
    };
  }
  if (header.tag === args.actualTag) {
    return { ok: true, header };
  }
  return {
    ok: false,
    message: formatMismatchMessage({
      path: header.path,
      expectedTag: header.tag,
      actualTag: args.actualTag,
      hashRecognized: args.sessionTags?.has(header.tag) ?? false,
      tagOriginPaths: [...(args.tagOriginPaths?.get(header.tag) ?? [])],
      anchorLines: args.anchorLines,
      fileLines: args.fileLines,
    }),
  };
}
