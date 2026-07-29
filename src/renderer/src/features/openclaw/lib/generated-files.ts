import { diffLines } from 'diff';
import type { ContentBlock, RawMessage } from '../stores/chat/types';

/* 文件内容类型 */
export type FileContentType = 'snapshot' | 'code' | 'html' | 'document' | 'video' | 'audio' | 'other';

/* 单次编辑操作的 old/new 替换对 */
export interface FileEditOp {
  old: string;
  new: string;
}

/* 文件行级变更统计 */
export interface FileLineStats {
  added: number;
  removed: number;
}

/* 文件基线快照（Write 前的磁盘内容） */
export type GeneratedFileBaseline =
  | { status: 'ok'; content: string }
  | { status: 'missing' }
  | { status: 'unavailable'; reason: string };

/* 文本文档扩展名集合（支持行内预览） */
const TEXT_DOCUMENT_EXTS = new Set(['.md', '.markdown', '.txt', '.rst', '.adoc']);
const PDF_PREVIEW_EXTS = new Set(['.pdf']);
const SHEET_PREVIEW_EXTS = new Set(['.xlsx', '.xls']);
const DOCX_PREVIEW_EXTS = new Set(['.docx']);
const PPTX_PREVIEW_EXTS = new Set(['.pptx']);

/* 富文档预览扩展名集合（PDF/Excel 需专用查看器） */
const RICH_DOCUMENT_EXTS = new Set(['.pdf', '.xlsx', '.xls']);

/* 生成的文件信息 */
export interface GeneratedFile {
  filePath: string;
  fileName: string;
  ext: string;
  mimeType: string;
  contentType: FileContentType;
  action: 'created' | 'modified';
  fullContent?: string;
  edits?: FileEditOp[];
  baseline?: GeneratedFileBaseline;
  lastSeenIndex: number;
}

/* 写入类工具名称集合 */
const WRITE_TOOLS = new Set([
  'Write', 'write_file', 'create_file', 'WriteFile', 'createFile', 'write',
]);

/* 编辑类工具名称集合 */
const EDIT_TOOLS = new Set([
  'Edit', 'edit', 'edit_file', 'EditFile',
  'StrReplace', 'str_replace', 'str_replace_editor',
  'MultiEdit', 'multi_edit', 'multiEdit',
]);

/* 文件路径可能的参数键名 */
const FILE_PATH_KEYS = ['file_path', 'filepath', 'path', 'fileName', 'file_name', 'target_path'];

/* 图片扩展名集合 */
const SNAPSHOT_EXTS = new Set([
  '.png', '.jpg', '.jpeg', '.gif', '.webp', '.bmp', '.svg', '.ico',
]);

/* 视频扩展名集合 */
const VIDEO_EXTS = new Set(['.mp4', '.webm', '.mov', '.avi', '.mkv']);

/* 音频扩展名集合 */
const AUDIO_EXTS = new Set(['.mp3', '.wav', '.ogg', '.flac', '.m4a']);

/* 文档扩展名集合 */
const DOCUMENT_EXTS = new Set([
  '.md', '.markdown', '.txt', '.rst', '.adoc',
  '.pdf', '.doc', '.docx', '.xls', '.xlsx', '.ppt', '.pptx',
]);

/* 代码扩展名集合 */
const CODE_EXTS = new Set([
  '.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs',
  '.py', '.rb', '.go', '.rs', '.java', '.kt', '.swift',
  '.c', '.cc', '.cpp', '.h', '.hpp', '.cs',
  '.json', '.yaml', '.yml', '.toml', '.xml',
  '.sh', '.bash', '.zsh', '.ps1',
  '.html', '.htm', '.css', '.scss', '.sass', '.less',
  '.sql', '.lua', '.r', '.dart',
]);

/* 扩展名到 MIME 类型映射 */
const EXT_MIME_MAP: Record<string, string> = {
  '.md': 'text/markdown', '.txt': 'text/plain', '.json': 'application/json',
  '.yaml': 'application/yaml', '.yml': 'application/yaml', '.toml': 'application/toml',
  '.xml': 'application/xml', '.html': 'text/html', '.htm': 'text/html',
  '.css': 'text/css', '.js': 'text/javascript', '.jsx': 'text/javascript',
  '.mjs': 'text/javascript', '.cjs': 'text/javascript',
  '.ts': 'text/typescript', '.tsx': 'text/typescript',
  '.py': 'text/x-python', '.sh': 'text/x-shellscript', '.bash': 'text/x-shellscript',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg',
  '.gif': 'image/gif', '.webp': 'image/webp', '.svg': 'image/svg+xml',
  '.mp4': 'video/mp4', '.webm': 'video/webm', '.mp3': 'audio/mpeg',
  '.pdf': 'application/pdf', '.csv': 'text/csv',
};

/* 根据 MIME 类型映射获取扩展名对应的 MIME 类型 */
export function getMimeTypeForExt(ext: string): string {
  return EXT_MIME_MAP[ext.toLowerCase()] ?? 'application/octet-stream';
}

/* 根据扩展名分类文件内容类型 */
export function classifyFileExt(ext: string): FileContentType {
  const lower = ext.toLowerCase();
  if (SNAPSHOT_EXTS.has(lower)) return 'snapshot';
  if (VIDEO_EXTS.has(lower)) return 'video';
  if (AUDIO_EXTS.has(lower)) return 'audio';
  if (lower === '.html' || lower === '.htm') return 'html';
  if (DOCUMENT_EXTS.has(lower)) return 'document';
  if (CODE_EXTS.has(lower)) return 'code';
  return 'other';
}

export function supportsInlineDocumentPreview(ext: string): boolean {
  const lower = ext.toLowerCase();
  return (
    TEXT_DOCUMENT_EXTS.has(lower)
    || PDF_PREVIEW_EXTS.has(lower)
    || SHEET_PREVIEW_EXTS.has(lower)
    || DOCX_PREVIEW_EXTS.has(lower)
    || PPTX_PREVIEW_EXTS.has(lower)
  );
}

export function supportsRichDocumentPreview(ext: string): boolean {
  const lower = ext.toLowerCase();
  return PDF_PREVIEW_EXTS.has(lower)
    || SHEET_PREVIEW_EXTS.has(lower)
    || DOCX_PREVIEW_EXTS.has(lower)
    || PPTX_PREVIEW_EXTS.has(lower);
}

export function isHtmlPreviewExt(ext: string | null | undefined): boolean {
  if (!ext) return false;
  return ext.toLowerCase() === '.html' || ext.toLowerCase() === '.htm';
}

export function isPdfPreviewExt(ext: string | null | undefined): boolean {
  if (!ext) return false;
  return PDF_PREVIEW_EXTS.has(ext.toLowerCase());
}

export function isSheetPreviewExt(ext: string | null | undefined): boolean {
  if (!ext) return false;
  return SHEET_PREVIEW_EXTS.has(ext.toLowerCase());
}

export function isDocxPreviewExt(ext: string | null | undefined): boolean {
  if (!ext) return false;
  return DOCX_PREVIEW_EXTS.has(ext.toLowerCase());
}

export function isPptxPreviewExt(ext: string | null | undefined): boolean {
  if (!ext) return false;
  return PPTX_PREVIEW_EXTS.has(ext.toLowerCase());
}

/* 提取路径中的文件名 */
export function basenameOf(path: string): string {
  if (!path) return '';
  const norm = path.replace(/\\/g, '/');
  const last = norm.lastIndexOf('/');
  return last >= 0 ? norm.slice(last + 1) : norm;
}

/* 提取路径中的扩展名 */
export function extnameOf(path: string): string {
  const name = basenameOf(path);
  const dot = name.lastIndexOf('.');
  if (dot <= 0) return '';
  return name.slice(dot);
}

/* 安全地将 unknown 转为 Record */
function asRecord(input: unknown): Record<string, unknown> | null {
  if (!input || typeof input !== 'object') return null;
  return input as Record<string, unknown>;
}

/* 从工具输入中提取文件路径 */
function pickFilePath(input: unknown): string | null {
  const rec = asRecord(input);
  if (!rec) return null;
  for (const key of FILE_PATH_KEYS) {
    const value = rec[key];
    if (typeof value === 'string' && value.trim()) return value.trim();
  }
  return null;
}

/* 写入内容的可能参数键名 */
const WRITE_CONTENT_KEYS = [
  'content', 'contents', 'text', 'body', 'data',
  'new_content', 'new_string', 'newString', 'string', 'source',
];

/* 从工具输入中提取写入内容 */
function pickWriteContent(input: unknown): string | undefined {
  const rec = asRecord(input);
  if (!rec) return undefined;
  for (const key of WRITE_CONTENT_KEYS) {
    const value = rec[key];
    if (typeof value === 'string') return value;
  }
  return undefined;
}

/* 编辑操作 old 部分的可能键名 */
const OLD_KEYS = [
  'old_string', 'oldString', 'old_str', 'oldStr',
  'old_text', 'oldText', 'old', 'oldContent', 'before', 'find', 'search',
];

/* 编辑操作 new 部分的可能键名 */
const NEW_KEYS = [
  'new_string', 'newString', 'new_str', 'newStr',
  'new_text', 'newText', 'new', 'newContent', 'after', 'replace', 'replacement',
];

/* 从 Record 中按键名列表提取字符串 */
function pickStringByKeys(rec: Record<string, unknown>, keys: string[]): string | undefined {
  for (const k of keys) {
    const v = rec[k];
    if (typeof v === 'string') return v;
  }
  return undefined;
}

/* 从工具输入中提取编辑操作列表 */
function pickEditOps(input: unknown): FileEditOp[] {
  const rec = asRecord(input);
  if (!rec) return [];
  const ops: FileEditOp[] = [];
  const singleOld = pickStringByKeys(rec, OLD_KEYS);
  const singleNew = pickStringByKeys(rec, NEW_KEYS);
  if (singleOld !== undefined || singleNew !== undefined) {
    ops.push({ old: singleOld ?? '', new: singleNew ?? '' });
  }
  const edits = rec.edits;
  if (Array.isArray(edits)) {
    for (const edit of edits as Array<Record<string, unknown>>) {
      const o = pickStringByKeys(edit, OLD_KEYS) ?? '';
      const n = pickStringByKeys(edit, NEW_KEYS) ?? '';
      if (o !== '' || n !== '') ops.push({ old: o, new: n });
    }
  }
  return ops;
}

/* 构建 GeneratedFile 对象 */
function buildGeneratedFile(
  filePath: string,
  action: 'created' | 'modified',
  parts: { fullContent?: string; edits?: FileEditOp[]; baseline?: GeneratedFileBaseline } | undefined,
  index: number,
): GeneratedFile {
  const fileName = basenameOf(filePath);
  const ext = extnameOf(filePath);
  return {
    filePath,
    fileName,
    ext,
    mimeType: getMimeTypeForExt(ext),
    contentType: classifyFileExt(ext),
    action,
    fullContent: parts?.fullContent,
    edits: parts?.edits,
    baseline: parts?.baseline,
    lastSeenIndex: index,
  };
}

/* 判断是否具有可渲染的 diff 内容 */
export function generatedFileHasContent(file: Pick<GeneratedFile, 'fullContent' | 'edits'>): boolean {
  if (file.fullContent != null) return true;
  if (file.edits?.length) {
    return file.edits.some((op) => (op.old ?? '') !== '' || (op.new ?? '') !== '');
  }
  return false;
}

/* 判断文件是否支持行内 diff 展示 */
export function supportsInlineDiff(file: Pick<GeneratedFile, 'ext' | 'contentType'>): boolean {
  if (file.contentType === 'document') {
    if (RICH_DOCUMENT_EXTS.has(file.ext.toLowerCase())) return false;
    return TEXT_DOCUMENT_EXTS.has(file.ext.toLowerCase());
  }
  if (file.contentType === 'snapshot' || file.contentType === 'video' || file.contentType === 'audio') return false;
  return true;
}

/* 行末标准化 */
function normaliseEol(text: string): string {
  return text.replace(/\r\n/g, '\n');
}

/* 计算文本的逻辑行数 */
function countLogicalLines(text: string): number {
  const normalized = normaliseEol(text);
  if (!normalized) return 0;
  const parts = normalized.split('\n');
  return normalized.endsWith('\n') ? Math.max(1, parts.length - 1) : parts.length;
}

/* 计算两段文本的行级变更统计 */
function diffLineStats(oldText: string, newText: string): FileLineStats {
  const pieces = diffLines(normaliseEol(oldText), normaliseEol(newText));
  let added = 0;
  let removed = 0;
  for (const piece of pieces) {
    const count = typeof piece.count === 'number' ? piece.count : countLogicalLines(piece.value);
    if (piece.added) added += count;
    if (piece.removed) removed += count;
  }
  return { added, removed };
}

/* 合并编辑操作的文本（按 old 或 new 方向） */
const SNIPPET_SEPARATOR = '\n\n';
function joinEditText(edits: FileEditOp[], side: 'old' | 'new'): string {
  return edits.map((op) => normaliseEol(op[side] ?? '')).join(SNIPPET_SEPARATOR);
}

/* 计算生成文件的行级变更统计 */
export function computeLineStats(file: GeneratedFile): FileLineStats | null {
  if (!supportsInlineDiff(file)) return null;
  if (file.edits?.length) {
    return diffLineStats(joinEditText(file.edits, 'old'), joinEditText(file.edits, 'new'));
  }
  if (file.fullContent == null) return null;
  if (file.baseline?.status === 'ok') {
    return diffLineStats(file.baseline.content, file.fullContent);
  }
  if (file.baseline?.status === 'missing') {
    return { added: countLogicalLines(file.fullContent), removed: 0 };
  }
  if (file.baseline?.status === 'unavailable') return null;
  if (file.action === 'created') {
    return { added: countLogicalLines(file.fullContent), removed: 0 };
  }
  return null;
}

/**
 * 从消息段中提取 AI 生成/修改的文件列表
 * 遍历 [triggerIndex, segmentEnd] 区间内的助手消息，收集工具调用中的文件操作
 * @param baselineGetter 可选的基线获取函数，用于在 Write 前获取磁盘文件内容
 */
export function extractGeneratedFiles(
  messages: RawMessage[],
  triggerIndex: number,
  segmentEnd: number,
  baselineGetter?: (filePath: string) => GeneratedFileBaseline | undefined,
): GeneratedFile[] {
  const map = new Map<string, GeneratedFile>();
  const start = Math.max(0, Math.min(triggerIndex + 1, messages.length));
  const end = Math.max(start - 1, Math.min(segmentEnd, messages.length - 1));

  for (let i = start; i <= end; i += 1) {
    const message = messages[i];
    if (!message || message.role !== 'assistant') continue;
    const content = message.content;
    if (!Array.isArray(content)) continue;

    for (const block of content as ContentBlock[]) {
      if (block.type !== 'tool_use' && block.type !== 'toolCall') continue;
      const name = typeof block.name === 'string' ? block.name : '';
      if (!name) continue;
      const input = block.input ?? block.arguments;
      const filePath = pickFilePath(input);
      if (!filePath) continue;

      const isWrite = WRITE_TOOLS.has(name);
      const isEdit = EDIT_TOOLS.has(name);
      const looksLikeFile = isWrite || isEdit || /\.[a-z0-9]{1,8}$/i.test(basenameOf(filePath));
      if (!isWrite && !isEdit && !looksLikeFile) continue;

      const existing = map.get(filePath);

      if (isWrite) {
        const newContent = pickWriteContent(input);
        const baseline = baselineGetter?.(filePath);
        map.set(filePath, buildGeneratedFile(
          filePath,
          existing ? 'modified' : (baseline?.status === 'missing' ? 'created' : (baseline ? 'modified' : 'created')),
          { fullContent: newContent, baseline },
          i,
        ));
        continue;
      }

      if (isEdit) {
        const newOps = pickEditOps(input);
        map.set(filePath, buildGeneratedFile(
          filePath,
          'modified',
          {
            fullContent: existing?.fullContent,
            edits: [...(existing?.edits ?? []), ...newOps],
            baseline: existing?.baseline,
          },
          i,
        ));
        continue;
      }

      if (!existing) {
        map.set(filePath, buildGeneratedFile(filePath, 'modified', undefined, i));
      } else {
        existing.lastSeenIndex = i;
      }
    }
  }

  return Array.from(map.values()).sort((a, b) => a.lastSeenIndex - b.lastSeenIndex);
}
