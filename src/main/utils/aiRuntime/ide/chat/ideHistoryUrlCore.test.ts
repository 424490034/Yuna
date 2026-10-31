import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

import { IdeHistoryUrlHandler, setHistoryRecordProvider } from './ideHistoryUrlCore';
import {
  registerArtifactsDir,
  resetRegisteredArtifactDirsForTests,
} from '../registry/registryHelpersCore';
import { AgentRegistryCore } from '../registry/agentRegistryCore';
import { writeSessionFile } from '../session/sessionJsonlCore';
import type { InternalUrl, ResolveContext } from './ideUrlRouterTypes';

/** 最小 InternalUrl 桩 */
function makeUrl(host: string): InternalUrl {
  return { rawHost: host, hostname: host, href: `history://${host}` } as unknown as InternalUrl;
}

/** history://current/full URL 桩 */
function makeFullUrl(): InternalUrl {
  return {
    rawHost: 'current',
    hostname: 'current',
    href: 'history://current/full',
    rawHref: 'history://current/full',
  } as unknown as InternalUrl;
}

/** history://current/compacted URL 桩（折叠视图） */
function makeCompactedUrl(): InternalUrl {
  return {
    rawHost: 'current',
    hostname: 'current',
    href: 'history://current/compacted',
    rawHref: 'history://current/compacted',
  } as unknown as InternalUrl;
}

describe('IdeHistoryUrlHandler 跨会话磁盘兜底', () => {
  let dir = '';

  beforeEach(() => {
    AgentRegistryCore.resetGlobalForTests();
    resetRegisteredArtifactDirsForTests();
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ide-history-'));
    // info 内存快照：仅含 mem-1
    setHistoryRecordProvider({
      listThreads: () => [{ id: 'mem-1', title: '内存线程', createdAt: 1, updatedAt: 2 }],
      getMessages: (threadId) =>
        threadId === 'mem-1' ? [{ role: 'user', content: 'hello' }] : undefined,
      getCurrentThreadId: () => 'mem-1',
    });
    // info 磁盘转录：disk-1（内存无）
    fs.writeFileSync(path.join(dir, 'disk-1.md'), 'disk body', 'utf-8');
    registerArtifactsDir(dir);
  });

  afterEach(() => {
    setHistoryRecordProvider(undefined);
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('索引合并磁盘态：内存无的 agent 也列入', async () => {
    const handler = new IdeHistoryUrlHandler();
    const resource = await handler.resolve(makeUrl(''));
    expect(resource.content).toContain('history://mem-1');
    expect(resource.content).toContain('history://disk-1');
    expect(resource.content).toContain('磁盘转录');
  });

  it('单线程读取：磁盘转录兜底命中', async () => {
    const handler = new IdeHistoryUrlHandler();
    const resource = await handler.resolve(makeUrl('disk-1'));
    expect(resource.content).toContain('disk body');
    expect(resource.content).toContain('磁盘转录');
  });

  it('内存线程仍优先（不读磁盘）', async () => {
    const handler = new IdeHistoryUrlHandler();
    const resource = await handler.resolve(makeUrl('mem-1'));
    expect(resource.content).toContain('hello');
    expect(resource.content).not.toContain('磁盘转录');
  });

  it('内存与磁盘都无 → 抛错', async () => {
    const handler = new IdeHistoryUrlHandler();
    await expect(handler.resolve(makeUrl('nope'))).rejects.toThrow();
  });

  it('complete 合并磁盘候选', async () => {
    const handler = new IdeHistoryUrlHandler();
    const options = await handler.complete();
    expect(options.map((option) => option.value).sort()).toEqual(['disk-1', 'mem-1']);
  });

  it('只读聚焦会话：磁盘兜底仅扫源目录，不可枚举注册表全目录', async () => {
    const source = fs.mkdtempSync(path.join(os.tmpdir(), 'ide-history-seance-'));
    fs.writeFileSync(path.join(source, 'source-1.md'), '源会话转录', 'utf-8');
    try {
      const context = {
        sessionId: 'seance-1',
        seanceSourceArtifactsDir: source,
      } as ResolveContext;
      const handler = new IdeHistoryUrlHandler();
      // info 索引：源目录磁盘转录在列，注册表目录的磁盘转录不可见
      const index = await handler.resolve(makeUrl(''), context);
      expect(index.content).toContain('history://source-1');
      expect(index.content).not.toContain('history://disk-1');
      // info 源目录转录可读
      const hit = await handler.resolve(makeUrl('source-1'), context);
      expect(hit.content).toContain('源会话转录');
      // info 注册表目录的磁盘转录按未知线程报错（不回退全量扫描）
      await expect(handler.resolve(makeUrl('disk-1'), context)).rejects.toThrow(/Unknown history thread/);
      // info 补全同样受限
      const options = await handler.complete(undefined, context);
      const values = options.map((option) => option.value);
      expect(values).toContain('source-1');
      expect(values).not.toContain('disk-1');
      // info locate 不得指向注册表目录的转录
      expect(await handler.locate(makeUrl('disk-1'), context)).toBeNull();
      expect(await handler.locate(makeUrl('source-1'), context)).toBe(path.join(source, 'source-1.md'));
    } finally {
      fs.rmSync(source, { recursive: true, force: true });
    }
  });

  it('磁盘 JSONL 会话文件兜底命中 + locate 返回路径', async () => {
    const sessionFile = path.join(dir, 'sess-1.jsonl');
    await writeSessionFile(sessionFile, { threadId: 'sess-1', workspaceKey: 'w', title: 'x', createdAt: 1 }, [
      { id: 'm1', parentId: null, timestamp: 1, kind: 'message', role: 'user', content: 'jsonl body' },
    ]);
    setHistoryRecordProvider({
      listThreads: () => [],
      getMessages: () => undefined,
      getCurrentThreadId: () => undefined,
      getSessionFile: (id) => (id === 'sess-1' ? sessionFile : undefined),
    });
    const handler = new IdeHistoryUrlHandler();
    const resource = await handler.resolve(makeUrl('sess-1'));
    expect(resource.content).toContain('jsonl body');
    expect(await handler.locate(makeUrl('sess-1'))).toBe(sessionFile);
    expect(await handler.locate(makeUrl(''))).toBeNull();
  });

  it('history://current/full：返回当前分支全量（压缩前原文不折叠）', async () => {
    const handler = new IdeHistoryUrlHandler();
    const branch = [
      { id: 'm1', parentId: null, timestamp: 1, kind: 'message', role: 'user', content: 'pre-compaction-payload' },
      { id: 'm2', parentId: 'm1', timestamp: 2, kind: 'message', role: 'assistant', content: 'kept-answer' },
      { id: 'c1', parentId: 'm2', timestamp: 3, kind: 'compaction', summary: '摘要文本', firstKeptEntryId: 'm2', tokensBefore: 10 },
    ];
    const ctx = {
      session: { threadId: 't1' },
      getSessionBranch: () => branch,
      experimentalContextManagement: true,
    } as unknown as ResolveContext;
    const resource = await handler.resolve(makeFullUrl(), ctx);
    // info 压缩前原文必须出现在全量视图中
    expect(resource.content).toContain('pre-compaction-payload');
    expect(resource.content).toContain('kept-answer');
    expect(resource.content).toContain('摘要文本');
  });

  it('history://current/compacted：折叠视图（压缩前原文不可见）', async () => {
    const handler = new IdeHistoryUrlHandler();
    const branch = [
      { id: 'm1', parentId: null, timestamp: 1, kind: 'message', role: 'user', content: 'pre-compaction-payload' },
      { id: 'm2', parentId: 'm1', timestamp: 2, kind: 'message', role: 'assistant', content: 'kept-answer' },
      { id: 'c1', parentId: 'm2', timestamp: 3, kind: 'compaction', summary: '摘要文本', firstKeptEntryId: 'm2', tokensBefore: 10 },
    ];
    const ctx = {
      session: { threadId: 't1' },
      getSessionBranch: () => branch,
      experimentalContextManagement: true,
    } as unknown as ResolveContext;
    const resource = await handler.resolve(makeCompactedUrl(), ctx);
    expect(resource.content).not.toContain('pre-compaction-payload');
    expect(resource.content).toContain('kept-answer');
    expect(resource.content).toContain('摘要文本');
  });

  it('history://current/full：开关关闭抛错', async () => {
    const handler = new IdeHistoryUrlHandler();
    const ctx = { session: { threadId: 't1' }, experimentalContextManagement: false } as unknown as ResolveContext;
    await expect(handler.resolve(makeFullUrl(), ctx)).rejects.toThrow();
  });

  it('locate：current/full 返回 null', async () => {
    const handler = new IdeHistoryUrlHandler();
    expect(await handler.locate(makeFullUrl())).toBeNull();
  });
});
