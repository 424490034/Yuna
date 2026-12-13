// info 会话冷存储测试：大字段外置→回载一致、未变字段复用、并发引用安全、与持久化主链接线
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

import { ColdStore, readColdTransiently } from '../sessionColdStoreCore';
import {
  disposeSessionColdStoresForTests,
  stowSessionColdEntries,
} from '../sessionColdStowCore';
import {
  appendCompactionEntry,
  appendMessageEntry,
  readSessionEntries,
  sessionFilePath,
  type SessionStoreMessage,
  type SessionThreadMeta,
} from '../sessionStoreCore';

// info 生成长文本（超过外置阈值）
function bigText(seed: string, length = 3000): string {
  return `${seed}-${'x'.repeat(length)}`;
}

// info 目录内 spill 文件列表
function findSpillFiles(dir: string): string[] {
  return fs.readdirSync(dir).filter((name) => name.startsWith('.session-cold-'));
}

// info 取自有属性描述符
function descOf(holder: object, key: string): PropertyDescriptor | undefined {
  return Object.getOwnPropertyDescriptor(holder, key);
}

describe('ColdStore', () => {
  let dir = '';

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'yuna-cold-store-'));
  });

  afterEach(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('大字段外置后透明回载一致，属性变为访问器后读回归还为数据属性', () => {
    const store = ColdStore.open(dir);
    expect(store).toBeDefined();
    const value = { text: bigText('alpha'), list: Array.from({ length: 200 }, (_, i) => i) };
    const holder: { content?: unknown } = { content: value };

    store!.stow(holder, 'content');
    // info 外置后属性为访问器
    expect(typeof descOf(holder, 'content')?.get).toBe('function');
    // info 读取透明回载，值一致
    expect(holder.content).toEqual(value);
    // info 读回后还原为数据属性
    expect(descOf(holder, 'content')?.value).toEqual(value);
    store!.dispose();
  });

  it('未变字段再次外置复用既有副本（spill 不增长）', () => {
    const store = ColdStore.open(dir)!;
    const value = { text: bigText('reuse') };
    const holder: { content?: unknown } = { content: value };

    store.stow(holder, 'content');
    const firstBytes = store.spilledBytes;
    // info 触发回载（还原为数据属性），再外置同值
    void holder.content;
    store.stow(holder, 'content');
    expect(store.spilledBytes).toBe(firstBytes);
    expect(holder.content).toEqual(value);
    store.dispose();
  });

  it('同一存储多个持有对象共享，读取互不影响', () => {
    const store = ColdStore.open(dir)!;
    const first = { text: bigText('one') };
    const second = { text: bigText('two') };
    const h1: { content?: unknown } = { content: first };
    const h2: { content?: unknown } = { content: second };

    store.stow(h1, 'content');
    store.stow(h2, 'content');
    expect(h1.content).toEqual(first);
    expect(h2.content).toEqual(second);
    store.dispose();
  });

  it('瞬态读取克隆不把外置字段拉回原对象', () => {
    const store = ColdStore.open(dir)!;
    const value = { text: bigText('clone') };
    const holder: { content?: unknown } = { content: value };

    store.stow(holder, 'content');
    const cloned = readColdTransiently(() => structuredClone(holder));
    expect(cloned.content).toEqual(value);
    // info 瞬态读取后原对象仍外置
    expect(typeof descOf(holder, 'content')?.get).toBe('function');
    expect(holder.content).toEqual(value);
    store.dispose();
  });
});

describe('sessionStoreCore 冷存储接线', () => {
  let root = '';
  const meta: SessionThreadMeta = { workspaceKey: 'folder:demo', title: '会话', createdAt: 1000 };

  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'yuna-cold-wire-'));
  });

  afterEach(() => {
    disposeSessionColdStoresForTests();
    fs.rmSync(root, { recursive: true, force: true });
  });

  it('压缩后上下文外消息大字段外置，读取与落盘原文一致', async () => {
    const contents = ['m1', 'm2', 'm3', 'm4', 'm5', 'm6'].map((seed) => bigText(seed));
    const ids: string[] = [];
    for (let index = 0; index < contents.length; index += 1) {
      const message: SessionStoreMessage = { id: `m${index + 1}`, role: 'user', content: contents[index] };
      const created = await appendMessageEntry({ root, meta, threadId: 'c1', message });
      ids.push(created.id);
    }
    // info 保留最后两条，前四条视为已压缩覆盖
    const compaction = await appendCompactionEntry({
      root,
      meta,
      threadId: 'c1',
      summary: '历史摘要',
      firstKeptEntryId: ids[4],
      tokensBefore: 1000,
    });
    expect(compaction.ok).toBe(true);

    const file = sessionFilePath({ root, workspaceKey: meta.workspaceKey, threadId: 'c1' });
    const entries = await readSessionEntries(file);
    const messages = entries.filter((entry) => entry.kind === 'message');

    // info 上下文外消息被外置
    const first = messages.find((entry) => entry.id === 'm1');
    expect(typeof descOf(first!, 'content')?.get).toBe('function');
    // info 读取透明回载，内容一致
    expect((first as unknown as { content: string }).content).toBe(contents[0]);
    // info 保留段未外置
    const kept = messages.find((entry) => entry.id === 'm5');
    expect(descOf(kept!, 'content')?.get).toBeUndefined();

    // info spill 落在会话数据目录内
    expect(findSpillFiles(path.dirname(file)).length).toBeGreaterThan(0);
    // info JSONL 仍为权威，保留完整原文
    const raw = fs.readFileSync(file, 'utf8');
    expect(raw.includes(contents[0])).toBe(true);
  });

  it('装载时对已压缩外消息外置，回载内容与快照一致', async () => {
    const contents = ['a', 'b', 'c', 'd', 'e', 'f'].map((seed) => bigText(seed));
    const ids: string[] = [];
    for (let index = 0; index < contents.length; index += 1) {
      const message: SessionStoreMessage = { id: `n${index + 1}`, role: 'assistant', content: contents[index] };
      const created = await appendMessageEntry({ root, meta, threadId: 'c2', message });
      ids.push(created.id);
    }
    await appendCompactionEntry({
      root,
      meta,
      threadId: 'c2',
      summary: '摘要',
      firstKeptEntryId: ids[4],
      tokensBefore: 800,
    });

    const file = sessionFilePath({ root, workspaceKey: meta.workspaceKey, threadId: 'c2' });
    const entries = await readSessionEntries(file);
    // info 显式对同一批 entry 再次外置，验证可重复调用且不破坏内容
    stowSessionColdEntries({ sessionFile: file, entries });
    const target = entries.find((entry) => entry.kind === 'message' && entry.id === 'n2');
    expect((target as unknown as { content: string }).content).toBe(contents[1]);
  });
});
