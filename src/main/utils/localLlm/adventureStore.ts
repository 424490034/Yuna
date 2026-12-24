/**
 * Adventure 存档：每个冒险一个 JSON 文件，包含读取、写入、编辑、删除与变更通知。
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import {
  ADVENTURE_FORMAT,
  MAX_CHOICES,
  MIN_CHOICES,
  applyStateChanges,
  descendantsOf,
  diffState,
  emptyState,
  metaOf,
  noChanges,
  type Adventure,
  type AdventureChange,
  type AdventureEdit,
  type AdventureMeta,
  type AdventureNode,
  type AdventureSetup,
  type AdventureState,
  type AdventureWorld,
  type Choice,
  type NodeInput,
  type PassageLength,
  type StateChanges,
  type StatValue,
} from '../../../shared/localLlm/adventure';
import { corruptName, readJson, writeJsonAtomic } from './adventureJsonFile';

// 冲突提示
export const CONFLICT_MESSAGE = '该段落在别处已被修改，请重新加载后再试。';
// 新版本格式提示
export const NEWER_FORMAT_MESSAGE = '这个冒险由更新版本的应用保存，请升级后再打开。';
// 冒险 ID 格式
export const ADVENTURE_ID = /^[a-z0-9-]{8,64}$/i;

// 校验冒险 ID
export function checkAdventureId(id: unknown): string {
  if (typeof id !== 'string' || !ADVENTURE_ID.test(id)) {
    throw new Error('这不是一个有效的冒险 ID。');
  }
  return id;
}

// 存储依赖
export interface AdventureStoreDeps {
  dir: string;
  now?: () => number;
  newId?: () => string;
  trash?: (filePath: string) => Promise<void>;
  emit?: (change: AdventureChange) => void;
}

// 字段长度上限
const LIMITS = { title: 120, genre: 80, premise: 4000, character: 1000, tone: 200, choice: 300 };
// 段落长度取值
const LENGTHS: PassageLength[] = ['short', 'medium', 'long'];

// 截断字符串
function clip(v: unknown, max: number): string {
  return typeof v === 'string' ? v.trim().slice(0, max) : '';
}

// 查找节点
function nodeAt(adv: Adventure, id: unknown): AdventureNode | undefined {
  return typeof id === 'string' && Object.hasOwn(adv.nodes, id) ? adv.nodes[id] : undefined;
}

// 把设置归一化
export function normalizeSetup(
  raw: Partial<AdventureSetup> | null | undefined,
  world?: AdventureWorld,
): AdventureSetup {
  const s = raw ?? {};
  const choiceCount = Math.min(
    MAX_CHOICES,
    Math.max(MIN_CHOICES, Math.round(Number(s.choiceCount)) || 3),
  );
  const temp =
    typeof s.temperature === 'number' && Number.isFinite(s.temperature)
      ? Math.min(2, Math.max(0, s.temperature))
      : null;
  const out: AdventureSetup = {
    title: clip(s.title, LIMITS.title) || 'Untitled adventure',
    genre: clip(s.genre, LIMITS.genre),
    premise: clip(s.premise, LIMITS.premise),
    character: clip(s.character, LIMITS.character),
    tone: clip(s.tone, LIMITS.tone),
    length: LENGTHS.includes(s.length as PassageLength) ? (s.length as PassageLength) : 'medium',
    choiceCount,
    modelId: typeof s.modelId === 'string' && s.modelId ? s.modelId : null,
    temperature: temp,
  };
  if (world) out.world = world;
  return out;
}

// 状态归一化
function normalizeState(raw: unknown): AdventureState {
  const o = (typeof raw === 'object' && raw !== null ? raw : {}) as Record<string, unknown>;
  const list = (v: unknown): string[] =>
    Array.isArray(v)
      ? v
          .filter((x): x is string => typeof x === 'string')
          .map((x) => x.trim())
          .filter(Boolean)
      : [];
  const stats: Record<string, StatValue> = {};
  if (typeof o.stats === 'object' && o.stats !== null && !Array.isArray(o.stats)) {
    for (const [k, v] of Object.entries(o.stats)) {
      if (!k.trim()) continue;
      if (typeof v === 'number' && Number.isFinite(v)) stats[k.trim()] = v;
      else if (typeof v === 'string') stats[k.trim()] = v;
    }
  }
  return { inventory: list(o.inventory), stats, flags: list(o.flags) };
}

// 是否为普通对象
function isRec(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

// 校验存档形状
function validShape(v: unknown, id: string): v is Adventure {
  if (!isRec(v)) return false;
  if (
    v.id !== id ||
    typeof v.format !== 'number' ||
    typeof v.rev !== 'number' ||
    typeof v.createdAt !== 'number' ||
    typeof v.updatedAt !== 'number'
  ) {
    return false;
  }
  if (!isRec(v.setup) || !isRec(v.nodes)) return false;
  if (v.rootId !== null && typeof v.rootId !== 'string') return false;
  if (v.currentId !== null && typeof v.currentId !== 'string') return false;
  for (const [key, n] of Object.entries(v.nodes)) {
    if (!isRec(n) || n.id !== key || (n.parentId !== null && typeof n.parentId !== 'string')) {
      return false;
    }
    if (
      typeof n.text !== 'string' ||
      typeof n.rev !== 'number' ||
      typeof n.createdAt !== 'number' ||
      !Array.isArray(n.choices) ||
      !isRec(n.input) ||
      !isRec(n.changes) ||
      !isRec(n.state)
    ) {
      return false;
    }
    if (!Array.isArray(n.state.inventory) || !Array.isArray(n.state.flags) || !isRec(n.state.stats)) {
      return false;
    }
  }
  return true;
}

// 新节点输入
export interface NewNode {
  parentId: string | null;
  input: NodeInput;
  text: string;
}

// 选项生成结果
export interface ChoosingResult {
  choices: string[];
  ended: boolean;
  changes: StateChanges;
}

// Adventure 存储
export class AdventureStore {
  // 当前时间
  private readonly now: () => number;
  // 生成 ID
  private readonly newId: () => string;
  // 每个冒险的写入链
  private chains = new Map<string, Promise<unknown>>();

  constructor(private readonly deps: AdventureStoreDeps) {
    this.now = deps.now ?? Date.now;
    this.newId = deps.newId ?? (() => globalThis.crypto.randomUUID());
  }

  // 生成一个新冒险 ID
  makeId(): string {
    return this.newId();
  }

  // 冒险文件路径
  private filePath(id: string): string {
    return path.join(this.deps.dir, `${checkAdventureId(id)}.json`);
  }

  // 读取冒险文件
  private async read(id: string): Promise<Adventure | null> {
    const file = this.filePath(id);
    const v = await readJson<unknown>(file, null);
    if (v === null) return null;
    if (!validShape(v, id)) {
      await fs.rename(file, corruptName(file)).catch(() => undefined);
      console.warn(`${file} 不是合法的冒险存档，已保留为 ${corruptName(file)}。`);
      return null;
    }
    return v;
  }

  // 列出全部冒险，最近玩的在前
  async list(): Promise<AdventureMeta[]> {
    const names = await fs.readdir(this.deps.dir).catch(() => [] as string[]);
    const out: AdventureMeta[] = [];
    for (const name of names) {
      const m = /^(.+)\.json$/.exec(name);
      if (!m || !ADVENTURE_ID.test(m[1])) continue;
      const adv = await this.read(m[1]).catch(() => null);
      if (adv) out.push(metaOf(adv));
    }
    return out.sort((a, b) => b.updatedAt - a.updatedAt || a.id.localeCompare(b.id));
  }

  // 读取单个冒险
  async get(id: string): Promise<Adventure> {
    const adv = await this.read(id);
    if (!adv) throw new Error('没有找到这个冒险。');
    if (adv.format > ADVENTURE_FORMAT) throw new Error(NEWER_FORMAT_MESSAGE);
    return adv;
  }

  // 串行执行同一冒险的写入
  private serial<T>(id: string, fn: () => Promise<T>): Promise<T> {
    const prev = this.chains.get(id) ?? Promise.resolve();
    const next = prev.catch(() => undefined).then(fn);
    this.chains.set(id, next);
    const cleanup = (): void => {
      if (this.chains.get(id) === next) this.chains.delete(id);
    };
    void next.then(cleanup, cleanup);
    return next;
  }

  // 提升 rev、保存并通知
  private async commit(
    adv: Adventure,
    change: Omit<AdventureChange, 'id' | 'rev' | 'meta'>,
  ): Promise<AdventureChange> {
    adv.rev += 1;
    adv.updatedAt = Math.max(this.now(), adv.updatedAt);
    await writeJsonAtomic(this.filePath(adv.id), adv);
    const out: AdventureChange = { id: adv.id, rev: adv.rev, ...change, meta: metaOf(adv) };
    this.deps.emit?.(out);
    return out;
  }

  // 创建冒险（尚无段落）
  async create(
    setup: Partial<AdventureSetup>,
    world?: AdventureWorld,
    id?: string,
  ): Promise<Adventure> {
    const newId = id ? checkAdventureId(id) : this.newId();
    checkAdventureId(newId);
    return this.serial(newId, async () => {
      if (await this.read(newId)) throw new Error('这个冒险已经存在。');
      const t = this.now();
      const adv: Adventure = {
        format: ADVENTURE_FORMAT,
        id: newId,
        setup: normalizeSetup(setup, world),
        nodes: {},
        rootId: null,
        currentId: null,
        rev: 0,
        createdAt: t,
        updatedAt: t,
      };
      await this.commit(adv, { setup: adv.setup });
      return adv;
    });
  }

  // 更新标题与生成设置
  updateSetup(id: string, patch: Partial<AdventureSetup>): Promise<AdventureChange> {
    checkAdventureId(id);
    return this.serial(id, async () => {
      const adv = await this.get(id);
      const p = { ...(patch ?? {}) } as Record<string, unknown>;
      if (!LENGTHS.includes(p.length as PassageLength)) delete p.length;
      if (typeof p.choiceCount !== 'number') delete p.choiceCount;
      const picked: Record<string, unknown> = {};
      for (const key of ['title', 'genre', 'tone', 'length', 'choiceCount', 'modelId', 'temperature']) {
        if (key in p && p[key] !== undefined) picked[key] = p[key];
      }
      const next = normalizeSetup({ ...adv.setup, ...picked }, adv.setup.world);
      if (!clip(p.title, LIMITS.title)) next.title = adv.setup.title;
      adv.setup = { ...next, premise: adv.setup.premise, character: adv.setup.character };
      return this.commit(adv, { setup: adv.setup });
    });
  }

  // 设置重新打开时的位置
  setCurrent(id: string, nodeId: string): Promise<AdventureChange> {
    checkAdventureId(id);
    return this.serial(id, async () => {
      const adv = await this.get(id);
      if (!nodeAt(adv, nodeId)) throw new Error('没有找到这个段落。');
      adv.currentId = nodeId;
      return this.commit(adv, { currentId: nodeId });
    });
  }

  // 新增段落（暂无选项）
  addNode(id: string, n: NewNode): Promise<{ change: AdventureChange; node: AdventureNode }> {
    checkAdventureId(id);
    return this.serial(id, async () => {
      const adv = await this.get(id);
      let parentState = emptyState();
      if (n.parentId === null) {
        if (adv.rootId !== null) throw new Error('开篇已经写过了。');
        if (n.input.kind !== 'start') throw new Error('只有开篇没有父段落。');
      } else {
        const parent = nodeAt(adv, n.parentId);
        if (!parent) throw new Error('这个段落要继续的父段落已经不存在。');
        if (n.input.kind === 'start') throw new Error('只有开篇可以开始故事。');
        parentState = parent.state;
      }
      const nodeId = this.newId();
      const node: AdventureNode = {
        id: nodeId,
        parentId: n.parentId,
        input: n.input,
        text: n.text,
        choices: [],
        ended: false,
        changes: noChanges(),
        state: {
          inventory: [...parentState.inventory],
          stats: { ...parentState.stats },
          flags: [...parentState.flags],
        },
        edited: false,
        rev: 1,
        createdAt: this.now(),
      };
      adv.nodes[nodeId] = node;
      const change: Omit<AdventureChange, 'id' | 'rev' | 'meta'> = {
        nodes: [node],
        currentId: nodeId,
      };
      adv.currentId = nodeId;
      if (n.parentId === null) {
        adv.rootId = nodeId;
        change.rootId = nodeId;
      }
      return { change: await this.commit(adv, change), node };
    });
  }

  // 设置选项、结局与状态变化，并沿分支向下重算状态
  setChoosing(
    id: string,
    nodeId: string,
    r: ChoosingResult,
    baseRev?: number,
  ): Promise<AdventureChange | null> {
    checkAdventureId(id);
    return this.serial(id, async () => {
      const adv = await this.get(id);
      const node = nodeAt(adv, nodeId);
      if (!node) throw new Error('没有找到这个段落。');
      if (baseRev !== undefined && node.rev !== baseRev) return null;
      node.ended = r.ended;
      node.choices = r.ended ? [] : r.choices.map((text) => ({ id: this.newId(), text }));
      node.changes = r.changes;
      node.rev += 1;
      const touched = this.carryDown(adv, node);
      return this.commit(adv, { nodes: touched });
    });
  }

  // 从父状态与本节点变化重算状态，并沿后代向下传播
  private carryDown(adv: Adventure, node: AdventureNode): AdventureNode[] {
    const parent = node.parentId ? nodeAt(adv, node.parentId) : undefined;
    node.state = applyStateChanges(parent?.state ?? emptyState(), node.changes);
    const touched = [node];
    for (const cid of descendantsOf(adv, node.id)) {
      const c = adv.nodes[cid];
      c.state = applyStateChanges(adv.nodes[c.parentId as string].state, c.changes);
      c.rev += 1;
      touched.push(c);
    }
    return touched;
  }

  // 手工编辑一个节点
  edit(e: AdventureEdit): Promise<AdventureChange> {
    checkAdventureId(e?.adventureId);
    return this.serial(e.adventureId, async () => {
      const adv = await this.get(e.adventureId);
      const node = nodeAt(adv, e.nodeId);
      if (!node) throw new Error('没有找到这个段落。');
      if (e.rev !== node.rev) throw new Error(CONFLICT_MESSAGE);
      let stateChanged = false;
      if (e.text !== undefined) {
        if (typeof e.text !== 'string' || !e.text.trim()) throw new Error('段落不能为空。');
        node.text = e.text.trim();
      }
      if (e.choices !== undefined) {
        if (!Array.isArray(e.choices)) throw new Error('选项必须是列表。');
        const known = new Set(node.choices.map((c) => c.id));
        const seen = new Set<string>();
        const next: Choice[] = [];
        for (const c of e.choices.slice(0, 10)) {
          const text = clip(c?.text, LIMITS.choice);
          if (!text) continue;
          const keep = typeof c.id === 'string' && known.has(c.id) && !seen.has(c.id);
          const cid = keep ? (c.id as string) : this.newId();
          seen.add(cid);
          next.push({ id: cid, text });
        }
        node.choices = next;
        if (next.length) node.ended = false;
      }
      if (e.state !== undefined) {
        const parent = node.parentId ? nodeAt(adv, node.parentId) : undefined;
        const base = parent?.state ?? emptyState();
        node.changes = diffState(base, normalizeState(e.state));
        stateChanged = true;
      }
      node.edited = true;
      node.rev += 1;
      const touched = stateChanged ? this.carryDown(adv, node) : [node];
      return this.commit(adv, { nodes: touched });
    });
  }

  // 删除节点及其后代
  deleteBranch(
    id: string,
    nodeId: string,
    rev: number,
    inUse?: (removed: Set<string>) => boolean,
  ): Promise<AdventureChange> {
    checkAdventureId(id);
    return this.serial(id, async () => {
      const adv = await this.get(id);
      const node = nodeAt(adv, nodeId);
      if (!node) throw new Error('没有找到这个段落。');
      if (node.parentId === null) throw new Error('开篇不能删除，请直接删除整个冒险。');
      if (rev !== node.rev) throw new Error(CONFLICT_MESSAGE);
      const removed = [node.id, ...descendantsOf(adv, node.id)];
      if (inUse?.(new Set(removed))) throw new Error('该分支正在生成，请先停止。');
      for (const rid of removed) delete adv.nodes[rid];
      const change: Omit<AdventureChange, 'id' | 'rev' | 'meta'> = { removedIds: removed };
      if (adv.currentId !== null && removed.includes(adv.currentId)) {
        adv.currentId = node.parentId;
        change.currentId = adv.currentId;
      }
      return this.commit(adv, change);
    });
  }

  // 删除整个冒险
  delete(id: string): Promise<void> {
    checkAdventureId(id);
    return this.serial(id, async () => {
      const file = this.filePath(id);
      if (!(await fs.stat(file).catch(() => null))) throw new Error('没有找到这个冒险。');
      if (this.deps.trash) await this.deps.trash(file);
      else await fs.rm(file, { force: true });
      this.deps.emit?.({ id, rev: null });
    });
  }
}
