/**
 * 提示词库存储：`<配置目录>/prompts.json`，保存 / 删除 / 记使用次数 / 导入导出。
 */
import { randomUUID } from 'node:crypto';
import {
  cleanPrompt,
  MAX_PROMPTS,
  MAX_PROMPT_TEXT,
  MAX_PROMPT_TITLE,
  parsePromptFile,
  type SavedPrompt,
} from '../../../shared/localLlm/prompts';
import { readJson, writeJsonAtomic } from './adventureJsonFile';

// 提示词库
export class PromptStore {
  private list: SavedPrompt[] = [];
  private loaded: Promise<void> | null = null;

  constructor(
    private readonly path: string,
    private readonly now: () => number = Date.now,
  ) {}

  // 读取文件
  private load(): Promise<void> {
    this.loaded ??= readJson<{ prompts?: unknown }>(this.path, {}).then((body) => {
      const t = this.now();
      this.list = [];
      for (const p of Array.isArray(body?.prompts) ? body.prompts : []) {
        const clean = cleanPrompt(p, t);
        if (clean && clean.id && !this.list.some((x) => x.id === clean.id)) this.list.push(clean);
      }
    });
    return this.loaded;
  }

  // 写回文件
  private async persist(): Promise<void> {
    await writeJsonAtomic(this.path, { version: 1, prompts: this.list });
  }

  // 排序后的列表
  private sorted(): SavedPrompt[] {
    return [...this.list].sort((a, b) =>
      a.title.localeCompare(b.title, undefined, { sensitivity: 'base', numeric: true }),
    );
  }

  // 全部提示词
  async all(): Promise<SavedPrompt[]> {
    await this.load();
    return this.sorted();
  }

  // 新增或修改
  async save(raw: unknown): Promise<SavedPrompt[]> {
    await this.load();
    const r = (raw ?? {}) as Record<string, unknown>;
    if (typeof r.title !== 'string' || !r.title.trim()) throw new Error('给提示词起个标题。');
    if (r.title.trim().length > MAX_PROMPT_TITLE) throw new Error(`标题最多 ${MAX_PROMPT_TITLE} 个字符。`);
    if (typeof r.text !== 'string' || !r.text.trim()) throw new Error('提示词没有正文。');
    if (r.text.length > MAX_PROMPT_TEXT) throw new Error(`正文最多 ${MAX_PROMPT_TEXT.toLocaleString()} 个字符。`);
    const t = this.now();
    const id = typeof r.id === 'string' ? r.id : '';
    const at = id ? this.list.findIndex((p) => p.id === id) : -1;
    if (id && at < 0) throw new Error('这条提示词已被删除。');
    if (at >= 0) {
      const old = this.list[at];
      this.list[at] = {
        ...old,
        ...cleanPrompt({ ...old, title: r.title, text: r.text }, t)!,
        id: old.id,
        createdAt: old.createdAt,
        updatedAt: t,
        uses: old.uses,
      };
    } else {
      if (this.list.length >= MAX_PROMPTS) throw new Error(`最多保存 ${MAX_PROMPTS} 条提示词，先删一些。`);
      this.list.push({
        ...cleanPrompt({ title: r.title, text: r.text }, t)!,
        id: randomUUID(),
        createdAt: t,
        updatedAt: t,
        uses: 0,
      });
    }
    await this.persist();
    return this.sorted();
  }

  // 删除
  async remove(id: string): Promise<SavedPrompt[]> {
    await this.load();
    this.list = this.list.filter((p) => p.id !== id);
    await this.persist();
    return this.sorted();
  }

  // 记一次使用
  async used(id: string): Promise<void> {
    await this.load();
    const p = this.list.find((x) => x.id === id);
    if (!p) return;
    p.uses += 1;
    await this.persist();
  }

  // 导入 JSON 文本（同标题 + 同正文的跳过）
  async importText(text: string): Promise<{ added: number; skipped: number; list: SavedPrompt[] }> {
    await this.load();
    let body: unknown;
    try {
      body = JSON.parse(text);
    } catch {
      throw new Error('文件不是 JSON。');
    }
    const t = this.now();
    const incoming = parsePromptFile(body, t);
    let added = 0;
    let skipped = 0;
    for (const p of incoming) {
      if (
        this.list.some((x) => x.title === p.title && x.text === p.text) ||
        this.list.length >= MAX_PROMPTS
      ) {
        skipped += 1;
        continue;
      }
      this.list.push({ ...p, id: randomUUID(), uses: 0 });
      added += 1;
    }
    if (added > 0) await this.persist();
    return { added, skipped, list: this.sorted() };
  }

  // 导出 JSON 文本
  async exportJson(): Promise<{ count: number; json: string }> {
    await this.load();
    const prompts = this.sorted().map(({ title, text, createdAt, updatedAt }) => ({
      title,
      text,
      createdAt,
      updatedAt,
    }));
    return {
      count: prompts.length,
      json: JSON.stringify({ kind: 'prompts', version: 1, prompts }, null, 2),
    };
  }
}
