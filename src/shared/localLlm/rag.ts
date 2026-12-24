/**
 * 文档文件夹（RAG）：设置、文件夹 / 命中类型、文本扩展名、来源标签、预算与提示块。
 */

// RAG 设置
export interface RagSettings {
  // 嵌入模型（模型库里的 GGUF id），null = 未选择
  embeddingModelId: string | null;
  // 嵌入模型的 GPU 层数；0 = 仅 CPU
  gpuLayers: number;
  // 每条消息加入的块数
  topK: number;
  // 这些块最多占的 token（按 字符 / 3.5 估算）
  budgetTokens: number;
  // 也把块加给使用 OpenRouter 的对话
  allowCloud: boolean;
}

// 默认 RAG 设置
export const DEFAULT_RAG_SETTINGS: RagSettings = {
  embeddingModelId: null,
  gpuLayers: 0,
  topK: 6,
  budgetTokens: 3000,
  allowCloud: false,
};
export const RAG_TOPK_MAX = 30;
export const RAG_BUDGET_MIN = 300;
export const RAG_BUDGET_MAX = 32000;

// 文件夹状态
export type RagFolderState = 'idle' | 'indexing' | 'error';

// 一个文件夹
export interface RagFolder {
  id: string;
  path: string;
  name: string;
  state: RagFolderState;
  files: number;
  chunks: number;
  // 被跳过的文件数（太大、读不了、不支持）
  skipped: number;
  indexedAt: number | null;
  // 建索引时用的嵌入模型名
  model: string | null;
  error?: string;
  // 建索引时：已完成 / 总数
  progress?: { done: number; total: number };
}

// 一个命中来源
export interface RagSource {
  folderId: string;
  folder: string;
  // 相对文件夹的路径（正斜杠）
  file: string;
  // 文本文件的 1 起始行号；或 PDF 的页号
  lines?: [number, number];
  page?: number;
  score: number;
}

// 命中（带文本）
export interface RagHit extends RagSource {
  text: string;
}

// 返回给对话界面的来源（不含块文本）
export interface RagChatSource {
  folder: string;
  file: string;
  lines?: [number, number];
  page?: number;
  score: number;
}

// 按扩展名识别的文本文件
export const RAG_TEXT_EXTENSIONS = new Set([
  'md', 'markdown', 'mdx', 'txt', 'text', 'rst', 'org', 'adoc', 'tex', 'csv', 'tsv', 'json', 'jsonl',
  'yaml', 'yml', 'toml', 'ini', 'cfg', 'conf', 'xml', 'html', 'htm',
  'ts', 'tsx', 'js', 'jsx', 'mjs', 'cjs', 'py', 'rs', 'go', 'java', 'kt', 'kts', 'swift', 'c', 'h', 'cc',
  'cpp', 'cxx', 'hpp', 'hh', 'cs', 'fs', 'rb', 'php', 'lua', 'pl', 'r', 'scala', 'dart',
  'sh', 'bash', 'zsh', 'ps1', 'psm1', 'bat', 'cmd', 'sql', 'graphql', 'proto', 'css', 'scss', 'less', 'vue',
  'svelte', 'cmake', 'gradle', 'qml', 'glsl', 'hlsl', 'cu', 'zig', 'nim', 'ex', 'exs', 'erl', 'hs', 'ml',
  'clj', 'el', 'vim',
]);
export const RAG_PDF_EXTENSIONS = new Set(['pdf']);
export const RAG_OFFICE_EXTENSIONS = new Set(['docx', 'xlsx', 'pptx']);
// 永不进入的目录
export const RAG_SKIP_DIRS = new Set([
  'node_modules', '__pycache__', 'venv', '.venv', 'dist', 'build', 'out', 'target', 'bin', 'obj', '.git',
]);

// 取扩展名（小写，不含点）
export function ragExtension(file: string): string {
  const name = file.split(/[\\/]/).pop() ?? '';
  const i = name.lastIndexOf('.');
  return i > 0 ? name.slice(i + 1).toLowerCase() : '';
}

// 是否可索引的文件
export function isRagFile(file: string): boolean {
  const ext = ragExtension(file);
  return RAG_TEXT_EXTENSIONS.has(ext) || RAG_PDF_EXTENSIONS.has(ext) || RAG_OFFICE_EXTENSIONS.has(ext);
}

// 来源标签："notes/a.md, lines 10-24" 或 "book.pdf, page 3"
export function sourceLabel(s: Pick<RagSource, 'file' | 'lines' | 'page'>): string {
  if (s.page) return `${s.file}, page ${s.page}`;
  if (s.lines) {
    return s.lines[0] === s.lines[1]
      ? `${s.file}, line ${s.lines[0]}`
      : `${s.file}, lines ${s.lines[0]}-${s.lines[1]}`;
  }
  return s.file;
}

// 按 token 预算保留命中（字符 / 3.5），最好的在前；至少保留一条（可截断）
export function withinBudget(hits: RagHit[], budgetTokens: number): RagHit[] {
  const maxChars = Math.floor(budgetTokens * 3.5);
  const out: RagHit[] = [];
  let used = 0;
  for (const h of hits) {
    if (used + h.text.length > maxChars) {
      if (out.length === 0) out.push({ ...h, text: h.text.slice(0, maxChars) });
      continue;
    }
    out.push(h);
    used += h.text.length;
  }
  return out;
}

// 加在用户消息前面的块
export function ragBlock(hits: RagHit[]): string {
  const parts = hits.map((h, i) => `[${i + 1}] ${h.folder}/${sourceLabel(h)}\n${h.text.trim()}`);
  return (
    "Excerpts from the user's documents that may help with the message below. Use them when they are relevant, say which " +
    'file you used (by its name), and say so when they do not answer the question.\n\n' +
    `<documents>\n${parts.join('\n\n')}\n</documents>\n\n`
  );
}

// 需要给文档 / 查询加前缀的嵌入模型
export function embedPrefixes(modelName: string): { doc: string; query: string } {
  const n = modelName.toLowerCase();
  if (n.includes('nomic-embed')) return { doc: 'search_document: ', query: 'search_query: ' };
  if (/\be5\b|[-_]e5[-_]|multilingual-e5/.test(n)) return { doc: 'passage: ', query: 'query: ' };
  if (n.includes('bge') && !n.includes('bge-m3')) {
    return { doc: '', query: 'Represent this sentence for searching relevant passages: ' };
  }
  if (n.includes('mxbai-embed')) {
    return { doc: '', query: 'Represent this sentence for searching relevant passages: ' };
  }
  if (n.includes('snowflake-arctic-embed')) {
    return { doc: '', query: 'Represent this sentence for searching relevant passages: ' };
  }
  return { doc: '', query: '' };
}
