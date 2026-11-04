/**
 * jsonReadIntegration — read_file 的 JSON 查询分流产物渲染
 *
 * 职责边界：只负责把「已读到的文本 + 解析出的查询选择器」渲染成工具结果文本
 * （执行查询、套用行选择器、按字符闸截断并给出续读指引）。路径准入、文件读取、
 * 二进制/大小判定仍留在调用方原管道，避免第二套读取实现。
 */
import { READ_OUTPUT_MAX_CHARS } from '../workspaceToolsCore';
import { isLineInRanges, parseLineRanges } from './grepSelectorCore';
import {
  JsonQueryError,
  executeJsonQuery,
  parseJsonReadRequest,
  type JsonReadRequest,
} from './jsonQueryCore';

/** JSON 查询渲染结果 */
export interface JsonReadRender {
  /** 成功时的输出文本（含查询头与截断/续读提示） */
  text: string;
  /** 失败时给模型看的错误文本（已带 error 前缀） */
  error?: string;
  /** 查询输出行数（调用方用于提示规模；行选择器生效时为切片后的行数） */
  totalLines: number;
}

/**
 * 判定路径是否走 JSON 查询分流（`path?q=…` 且查询串可解析）
 * @param relPath 工具入参路径
 */
export function isJsonQueryPath(relPath: string): boolean {
  return parseJsonReadRequest(relPath) !== null;
}

/** 解析路径为查询请求（非查询形态返回 null） */
export function resolveJsonReadRequest(relPath: string): JsonReadRequest | null {
  return parseJsonReadRequest(relPath);
}

/**
 * 对查询输出套用 `:N-M` 行选择器
 * @param text 查询输出
 * @param lineSelector 行选择器原文（解析失败时原样返回全文）
 */
function applyLineSelector(text: string, lineSelector: string | undefined): string {
  if (lineSelector === undefined) {
    return text;
  }
  const ranges = parseLineRanges(lineSelector);
  if (ranges === null) {
    return text;
  }
  const lines = text.split('\n');
  return lines.filter((_, index) => isLineInRanges(index + 1, ranges)).join('\n');
}

/**
 * 执行 JSON 查询并渲染为工具结果
 *
 * 头部标注实际生效的过滤器（模型据此构造下一页），尾部按字符闸给出截断提示。
 * @param input 文件文本 / 目标路径 / 查询请求
 */
export function renderJsonQueryRead(input: {
  text: string;
  filePath: string;
  request: JsonReadRequest;
}): JsonReadRender {
  const { text, filePath, request } = input;
  let output: string;
  try {
    output = executeJsonQuery(text, filePath, request.selector);
  } catch (error) {
    if (error instanceof JsonQueryError) {
      return { text: '', error: error.message, totalLines: 0 };
    }
    return {
      text: '',
      error: `error: JSON query failed: ${error instanceof Error ? error.message : String(error)}`,
      totalLines: 0,
    };
  }
  const sliced = applyLineSelector(output, request.lineSelector);
  const totalLines = sliced === '' ? 0 : sliced.split('\n').length;
  const flags = `${request.selector.raw ? '&raw=true' : ''}${request.selector.compact ? '&compact=true' : ''}`;
  const header = `[${filePath}?q=${request.selector.query}${flags}]`;
  let body = sliced;
  let footer = '';
  if (body.length > READ_OUTPUT_MAX_CHARS) {
    body = body.slice(0, READ_OUTPUT_MAX_CHARS);
    footer =
      `\n\n[output truncated at ${body.length} chars of ${sliced.length}; ` +
      'narrow the filter or add ?offset=/&limit= to page through results]';
  } else if (request.lineSelector !== undefined) {
    footer = `\n\n[line selector :${request.lineSelector} applied to the query output (${totalLines} lines)]`;
  }
  return { text: `${header}\n${body}${footer}`, totalLines };
}
