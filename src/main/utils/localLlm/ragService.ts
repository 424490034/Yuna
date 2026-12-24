/**
 * 文档文件夹 RAG：每个文件夹一份索引（index.json 块 + vectors.bin float32 向量），按大小与修改时间增量更新，最近邻检索。
 */
import { randomBytes } from 'node:crypto';
import { existsSync, promises as fs } from 'node:fs';
import { basename, isAbsolute, join, relative, sep } from 'node:path';
import {
  embedPrefixes,
  isRagFile,
  RAG_PDF_EXTENSIONS,
  RAG_OFFICE_EXTENSIONS,
  RAG_SKIP_DIRS,
  ragExtension,
  type RagFolder,
  type RagHit,
} from '../../../shared/localLlm/rag';
import { htmlToText } from './webHtml';
import { chunkPages, chunkText } from './ragChunk';
import type { Embedder } from './ragEmbedder';

export const RAG_INDEX_VERSION = 1;
export const MAX_FILES = 20_000;
export const MAX_TEXT_BYTES = 5 * 1024 * 1024;
export const MAX_PDF_BYTES = 200 * 1024 * 1024;

// 存储的块
interface StoredChunk {
  text: string;
  line0?: number;
  line1?: number;
  page?: number;
}

// 存储的文件
interface StoredFile {
  mtimeMs: number;
  size: number;
  chunks: StoredChunk[];
}

// 索引文件
interface IndexFile {
  version: number;
  model: string;
  dim: number;
  files: Record<string, StoredFile>;
  skipped: number;
}

// 已加载的索引
interface Loaded {
  index: IndexFile;
  // 块 i 是 files[order[i].file].chunks[order[i].k]
  order: { file: string; k: number }[];
  vectors: Float32Array;
}

// 文件夹记录
interface FolderRecord {
  id: string;
  path: string;
  indexedAt: number | null;
  model: string | null;
  files: number;
  chunks: number;
  skipped: number;
  error?: string;
}

// 服务依赖
export interface RagDeps {
  dataDir: string;
  embedder: Embedder;
  // 读取 PDF 各页文本（null = 跳过 PDF）
  readPdf?: (path: string, signal?: AbortSignal) => Promise<{ page: number; text: string }[]>;
  // 读取 Office 文件纯文本（null = 跳过 Office）
  readOfficeText?: (path: string, signal?: AbortSignal) => Promise<string>;
  onChange: (folders: RagFolder[]) => void;
}

// 列出 root 下要索引的文件（正斜杠相对路径），跳过隐藏 / 构建目录与链接
export async function listRagFiles(root: string, max = MAX_FILES): Promise<string[]> {
  const out: string[] = [];
  const walk = async (dir: string, depth: number): Promise<void> => {
    if (depth > 20 || out.length >= max) return;
    let entries: import('node:fs').Dirent[];
    try {
      entries = await fs.readdir(dir, { withFileTypes: true });
    } catch {
      return;
    }
    entries.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
    for (const e of entries) {
      if (out.length >= max) return;
      if (e.name.startsWith('.') || e.isSymbolicLink()) continue;
      const full = join(dir, e.name);
      if (e.isDirectory()) {
        if (!RAG_SKIP_DIRS.has(e.name.toLowerCase())) await walk(full, depth + 1);
      } else if (e.isFile() && isRagFile(e.name)) {
        out.push(relative(root, full).split(sep).join('/'));
      }
    }
  };
  await walk(root, 0);
  return out;
}

// 缓冲区是否像文本（前 8KB 无 NUL）
function looksText(b: Buffer): boolean {
  return !b.subarray(0, 8192).includes(0);
}

// RAG 服务
export class RagService {
  private folders: FolderRecord[] = [];
  private loaded = new Map<string, Loaded>();
  private indexing = new Map<string, { done: number; total: number }>();
  private queue: { id: string; full: boolean }[] = [];
  private runningId: string | null = null;
  private ctrl: AbortController | null = null;
  private saving: Promise<void> = Promise.resolve();

  constructor(private readonly deps: RagDeps) {}

  // 文件夹列表路径
  private get listPath(): string {
    return join(this.deps.dataDir, 'folders.json');
  }

  // 读取已保存的文件夹列表
  async init(): Promise<void> {
    try {
      const raw = JSON.parse(await fs.readFile(this.listPath, 'utf8')) as FolderRecord[];
      this.folders = Array.isArray(raw)
        ? raw.filter(
            (f) =>
              f &&
              typeof f.id === 'string' &&
              /^[a-z0-9]+$/.test(f.id) &&
              typeof f.path === 'string',
          )
        : [];
    } catch {
      this.folders = [];
    }
  }

  // 列出文件夹
  list(): RagFolder[] {
    return this.folders.map((f) => {
      const p = this.indexing.get(f.id);
      return {
        id: f.id,
        path: f.path,
        name: basename(f.path) || f.path,
        state: p ? 'indexing' : f.error ? 'error' : 'idle',
        files: f.files,
        chunks: f.chunks,
        skipped: f.skipped,
        indexedAt: f.indexedAt,
        model: f.model,
        ...(f.error ? { error: f.error } : {}),
        ...(p ? { progress: { ...p } } : {}),
      };
    });
  }

  // 通知变化
  private changed(): void {
    this.deps.onChange(this.list());
  }

  // 保存文件夹列表
  private save(): Promise<void> {
    const text = JSON.stringify(this.folders, null, 2);
    this.saving = this.saving
      .then(async () => {
        await fs.mkdir(this.deps.dataDir, { recursive: true });
        const tmp = `${this.listPath}.${randomBytes(3).toString('hex')}.tmp`;
        await fs.writeFile(tmp, text);
        await fs.rename(tmp, this.listPath);
      })
      .catch(() => undefined);
    return this.saving;
  }

  // 添加文件夹并开始索引
  async add(path: string): Promise<{ ok: true; folder: RagFolder } | { ok: false; error: string }> {
    const p = path.trim().replace(/[\\/]+$/, '');
    if (!p || !isAbsolute(p) || /^[\\/]{2}/.test(p)) {
      return { ok: false, error: 'Choose a folder on this PC.' };
    }
    try {
      if (!(await fs.stat(p)).isDirectory()) return { ok: false, error: 'That is not a folder.' };
    } catch {
      return { ok: false, error: 'That folder does not exist.' };
    }
    const norm = (s: string): string => (process.platform === 'win32' ? s.toLowerCase() : s);
    if (this.folders.some((f) => norm(f.path) === norm(p))) {
      return { ok: false, error: 'That folder is already added.' };
    }
    const rec: FolderRecord = {
      id: randomBytes(6).toString('hex'),
      path: p,
      indexedAt: null,
      model: null,
      files: 0,
      chunks: 0,
      skipped: 0,
    };
    this.folders.push(rec);
    await this.save();
    this.reindex(rec.id);
    return { ok: true, folder: this.list().find((f) => f.id === rec.id) as RagFolder };
  }

  // 移除文件夹
  async remove(id: string): Promise<void> {
    const i = this.folders.findIndex((f) => f.id === id);
    if (i < 0) return;
    this.queue = this.queue.filter((q) => q.id !== id);
    if (this.runningId === id) this.ctrl?.abort();
    this.folders.splice(i, 1);
    this.loaded.delete(id);
    await this.save();
    await fs.rm(join(this.deps.dataDir, id), { recursive: true, force: true }).catch(() => undefined);
    this.changed();
  }

  // 排入索引更新（默认只更新变化的文件，full 为全部重建）
  reindex(id: string, full = false): void {
    if (!this.folders.some((f) => f.id === id)) return;
    const q = this.queue.find((x) => x.id === id);
    if (q) q.full ||= full;
    else this.queue.push({ id, full });
    if (!this.indexing.has(id)) this.indexing.set(id, { done: 0, total: 0 });
    this.changed();
    void this.pump();
  }

  // 等待队列与运行中的索引结束
  async idle(): Promise<void> {
    while (this.runningId || this.queue.length > 0) {
      await new Promise((r) => setTimeout(r, 20));
    }
  }

  // 队列泵
  private async pump(): Promise<void> {
    if (this.runningId) return;
    const next = this.queue.shift();
    if (!next) return;
    this.runningId = next.id;
    this.ctrl = new AbortController();
    try {
      await this.build(next.id, next.full, this.ctrl.signal);
    } finally {
      this.runningId = null;
      this.ctrl = null;
      if (!this.queue.some((q) => q.id === next.id)) this.indexing.delete(next.id);
      this.changed();
      void this.pump();
    }
  }

  // 文件夹索引目录
  private dir(id: string): string {
    return join(this.deps.dataDir, id);
  }

  // 加载索引
  private async load(id: string): Promise<Loaded | null> {
    const hit = this.loaded.get(id);
    if (hit) return hit;
    try {
      const index = JSON.parse(
        await fs.readFile(join(this.dir(id), 'index.json'), 'utf8'),
      ) as IndexFile;
      if (index.version !== RAG_INDEX_VERSION) return null;
      const buf = await fs.readFile(join(this.dir(id), 'vectors.bin'));
      const vectors = new Float32Array(
        buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength),
      );
      const order: Loaded['order'] = [];
      for (const [file, f] of Object.entries(index.files)) {
        f.chunks.forEach((_, k) => order.push({ file, k }));
      }
      if (vectors.length !== order.length * index.dim) return null;
      const l = { index, order, vectors };
      this.loaded.set(id, l);
      return l;
    } catch {
      return null;
    }
  }

  // 读取文件的块
  private async chunksOf(
    full: string,
    rel: string,
    size: number,
    signal: AbortSignal,
  ): Promise<StoredChunk[] | null> {
    const ext = ragExtension(rel);
    if (RAG_PDF_EXTENSIONS.has(ext)) {
      if (!this.deps.readPdf || size > MAX_PDF_BYTES) return null;
      const pages = await this.deps.readPdf(full, signal);
      return chunkPages(pages).map((c) => ({ text: c.text, page: c.page }));
    }
    if (RAG_OFFICE_EXTENSIONS.has(ext)) {
      if (!this.deps.readOfficeText || size > MAX_TEXT_BYTES * 4) return null;
      const text = await this.deps.readOfficeText(full, signal);
      if (!text.trim()) return null;
      return chunkText(text, ext).map((c) => ({ text: c.text, line0: c.line0, line1: c.line1 }));
    }
    if (size > MAX_TEXT_BYTES) return null;
    const buf = await fs.readFile(full);
    if (!looksText(buf)) return null;
    let text = buf.toString('utf8').replace(/^\uFEFF/, '');
    if (ext === 'html' || ext === 'htm') text = htmlToText(text);
    return chunkText(text, ext).map((c) => ({ text: c.text, line0: c.line0, line1: c.line1 }));
  }

  // 构建索引
  private async build(id: string, full: boolean, signal: AbortSignal): Promise<void> {
    const rec = this.folders.find((f) => f.id === id);
    if (!rec) return;
    const model = this.deps.embedder.name();
    try {
      if (!model) throw new Error('Choose an embedding model in Settings ▸ Document folders first.');
      if (!existsSync(rec.path)) throw new Error('The folder is gone.');
      const old = full ? null : await this.load(id);
      const reuse = old && old.index.model === model ? old : null;
      const files = await listRagFiles(rec.path);
      const progress = { done: 0, total: files.length };
      this.indexing.set(id, progress);
      this.changed();
      const prefix = embedPrefixes(model).doc;
      const next: IndexFile = { version: RAG_INDEX_VERSION, model, dim: reuse?.index.dim ?? 0, files: {}, skipped: 0 };
      const vecs: Float32Array[] = [];
      const oldVecs = new Map<string, Float32Array[]>();
      if (reuse) {
        reuse.order.forEach((o, i) => {
          const list = oldVecs.get(o.file) ?? [];
          list.push(reuse.vectors.subarray(i * reuse.index.dim, (i + 1) * reuse.index.dim));
          oldVecs.set(o.file, list);
        });
      }
      let lastEmit = 0;
      for (const rel of files) {
        signal.throwIfAborted();
        const fullPath = join(rec.path, ...rel.split('/'));
        let st: import('node:fs').Stats;
        try {
          st = await fs.stat(fullPath);
        } catch {
          continue;
        }
        const prev = reuse?.index.files[rel];
        if (prev && prev.mtimeMs === st.mtimeMs && prev.size === st.size && oldVecs.has(rel)) {
          next.files[rel] = prev;
          vecs.push(...(oldVecs.get(rel) ?? []));
        } else {
          let chunks: StoredChunk[] | null;
          try {
            chunks = await this.chunksOf(fullPath, rel, st.size, signal);
          } catch (error) {
            if (signal.aborted) throw error;
            chunks = null;
          }
          if (chunks === null) next.skipped += 1;
          else if (chunks.length > 0) {
            const v = await this.deps.embedder.embed(
              chunks.map((c) => prefix + c.text),
              signal,
            );
            if (!next.dim) next.dim = v[0].length;
            if (v.some((x) => x.length !== next.dim)) {
              throw new Error(
                'The embedding model changed size while indexing; index the folder again.',
              );
            }
            next.files[rel] = { mtimeMs: st.mtimeMs, size: st.size, chunks };
            vecs.push(...v);
          }
        }
        progress.done += 1;
        if (Date.now() - lastEmit > 500) {
          lastEmit = Date.now();
          this.changed();
        }
      }
      const flat = new Float32Array(vecs.length * next.dim);
      vecs.forEach((v, i) => flat.set(v, i * next.dim));
      await fs.mkdir(this.dir(id), { recursive: true });
      const tmp = randomBytes(3).toString('hex');
      await fs.writeFile(
        join(this.dir(id), `vectors.bin.${tmp}`),
        Buffer.from(flat.buffer, flat.byteOffset, flat.byteLength),
      );
      await fs.writeFile(join(this.dir(id), `index.json.${tmp}`), JSON.stringify(next));
      await fs.rename(join(this.dir(id), `vectors.bin.${tmp}`), join(this.dir(id), 'vectors.bin'));
      await fs.rename(join(this.dir(id), `index.json.${tmp}`), join(this.dir(id), 'index.json'));
      this.loaded.delete(id);
      Object.assign(rec, {
        indexedAt: Date.now(),
        model,
        files: Object.keys(next.files).length,
        chunks: vecs.length,
        skipped: next.skipped,
        error: undefined,
      });
    } catch (error) {
      if (!signal.aborted) rec.error = (error as Error).message;
    }
    await this.save();
  }

  // 检索：给定文件夹里与 query 最近的块，最好的在前
  async search(folderIds: string[], query: string, k: number, signal?: AbortSignal): Promise<RagHit[]> {
    const model = this.deps.embedder.name();
    if (!model) throw new Error('Choose an embedding model in Settings ▸ Document folders first.');
    const sets: { rec: FolderRecord; l: Loaded }[] = [];
    for (const id of folderIds) {
      const rec = this.folders.find((f) => f.id === id);
      const l = rec ? await this.load(id) : null;
      if (rec && l && l.index.model === model && l.order.length > 0) sets.push({ rec, l });
    }
    if (sets.length === 0 || !query.trim()) return [];
    const [q] = await this.deps.embedder.embed(
      [embedPrefixes(model).query + query.slice(0, 4000)],
      signal,
    );
    const scored: { score: number; rec: FolderRecord; l: Loaded; i: number }[] = [];
    for (const s of sets) {
      const { dim } = s.l.index;
      if (dim !== q.length) continue;
      for (let i = 0; i < s.l.order.length; i += 1) {
        let d = 0;
        const off = i * dim;
        for (let j = 0; j < dim; j += 1) d += q[j] * s.l.vectors[off + j];
        scored.push({ score: d, rec: s.rec, l: s.l, i });
      }
    }
    scored.sort((a, b) => b.score - a.score);
    return scored.slice(0, k).map(({ score, rec, l, i }) => {
      const o = l.order[i];
      const c = l.index.files[o.file].chunks[o.k];
      return {
        folderId: rec.id,
        folder: basename(rec.path) || rec.path,
        file: o.file,
        ...(c.page ? { page: c.page } : c.line0 ? { lines: [c.line0, c.line1 ?? c.line0] as [number, number] } : {}),
        score: Math.round(score * 1000) / 1000,
        text: c.text,
      };
    });
  }

  // 释放
  dispose(): void {
    this.ctrl?.abort();
  }
}
