/**
 * workspaceSemanticSearch — 工作区语义检索编排
 *
 * 口径：有界枚举文件、切片、批量嵌入与余弦排序；不建立持久向量索引。
 */

import { chunkFileContent, rankSemanticChunks } from './semanticSearchCore';

/** 单次最多扫描文件数 */
const MAX_FILES = 800;
/** 单文件最大字节数 */
const MAX_FILE_BYTES = 256 * 1024;
/** 单次最多切片数 */
const MAX_CHUNKS = 400;
/** 返回条数上限 */
const MAX_LIMIT = 20;
/** 相似度阈值 */
const MIN_SCORE = 0.2;
/** 嵌入批大小 */
const EMBED_BATCH_SIZE = 16;

/** 文本类扩展名 */
const TEXT_EXTENSIONS = new Set([
  '.ts',
  '.tsx',
  '.js',
  '.jsx',
  '.mjs',
  '.cjs',
  '.json',
  '.md',
  '.mdx',
  '.css',
  '.scss',
  '.less',
  '.html',
  '.vue',
  '.svelte',
  '.py',
  '.go',
  '.rs',
  '.java',
  '.kt',
  '.c',
  '.h',
  '.cpp',
  '.hpp',
  '.cs',
  '.rb',
  '.php',
  '.swift',
  '.sh',
  '.ps1',
  '.yml',
  '.yaml',
  '.toml',
  '.xml',
  '.txt',
  '.sql',
  '.graphql',
  '.proto',
]);

/** 语义检索结果 */
export interface SemanticSearchResult {
  /** 查询词 */
  query: string;
  /** 命中片段 */
  results: Array<{
    path: string;
    line: number;
    snippet: string;
    score: number;
  }>;
  /** 截断标记 */
  truncated: { files: boolean; chunks: boolean };
  /** 附加说明（无工作区等） */
  note?: string;
}

/** 工作区语义检索依赖 */
export interface SemanticSearchDeps {
  /** 枚举工作区文本文件（相对路径） */
  listFiles: (root: string) => Promise<string[]>;
  /** 读取文件文本 */
  readFile: (relPath: string) => Promise<string>;
  /** 批量嵌入 */
  embed: (texts: string[]) => Promise<number[][]>;
  /** 取消信号 */
  signal?: AbortSignal;
}

/** 判断扩展名是否文本类 */
function isTextFile(file: string): boolean {
  const index = file.lastIndexOf('.');
  return index >= 0 && TEXT_EXTENSIONS.has(file.slice(index).toLowerCase());
}

/** 有界并发映射（保持结果顺序） */
async function mapLimit<T, R>(
  items: readonly T[],
  limit: number,
  fn: (item: T, index: number) => Promise<R>,
): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let cursor = 0;
  const workers = Array.from(
    { length: Math.min(limit, items.length) },
    async () => {
      for (;;) {
        const index = cursor;
        cursor += 1;
        if (index >= items.length) {
          return;
        }
        results[index] = await fn(items[index]!, index);
      }
    },
  );
  await Promise.all(workers);
  return results;
}

/** 执行工作区语义检索 */
export async function searchWorkspaceSemantics(
  input: { workspaceRoot: string | undefined; query: string; limit: number },
  deps: SemanticSearchDeps,
): Promise<SemanticSearchResult> {
  if (!input.workspaceRoot) {
    return {
      query: input.query,
      results: [],
      truncated: { files: false, chunks: false },
      note: '当前会话没有工作区，无法执行语义检索。',
    };
  }
  const files = (await deps.listFiles(input.workspaceRoot))
    .filter(isTextFile)
    .slice(0, MAX_FILES);
  const loaded = await mapLimit(files, 8, async (file) => {
    if (deps.signal?.aborted) {
      throw new Error('语义检索已取消');
    }
    const content = await deps.readFile(file);
    return Buffer.byteLength(content, 'utf8') > MAX_FILE_BYTES
      ? null
      : { file, content };
  });
  const chunks: Array<{
    path: string;
    startLine: number;
    endLine: number;
    text: string;
  }> = [];
  for (const item of loaded) {
    if (!item) {
      continue;
    }
    chunks.push(...chunkFileContent(item.file, item.content));
    if (chunks.length >= MAX_CHUNKS) {
      break;
    }
  }
  const limited = chunks.slice(0, MAX_CHUNKS);
  if (limited.length === 0) {
    return {
      query: input.query,
      results: [],
      truncated: { files: files.length >= MAX_FILES, chunks: false },
    };
  }
  const texts = [input.query, ...limited.map((chunk) => chunk.text)];
  const vectors: number[][] = [];
  for (let index = 0; index < texts.length; index += EMBED_BATCH_SIZE) {
    if (deps.signal?.aborted) {
      throw new Error('语义检索已取消');
    }
    vectors.push(...(await deps.embed(texts.slice(index, index + EMBED_BATCH_SIZE))));
  }
  const [queryVector, ...chunkVectors] = vectors;
  const ranked = rankSemanticChunks(
    queryVector ?? [],
    limited.map((chunk, index) => ({
      ...chunk,
      vector: chunkVectors[index] ?? [],
    })),
    { limit: Math.min(input.limit, MAX_LIMIT), minScore: MIN_SCORE },
  );
  return {
    query: input.query,
    results: ranked.map((chunk) => ({
      path: chunk.path,
      line: chunk.startLine,
      snippet: chunk.text.slice(0, 300),
      score: chunk.score,
    })),
    truncated: {
      files: files.length >= MAX_FILES,
      chunks: chunks.length >= MAX_CHUNKS,
    },
  };
}
