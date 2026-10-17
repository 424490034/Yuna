import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

import { IdeHistoryUrlHandler, setHistoryRecordProvider } from './ideHistoryUrlCore';
import {
  registerArtifactsDir,
  resetRegisteredArtifactDirsForTests,
} from '../registry/registryHelpersCore';
import { AgentRegistryCore } from '../registry/agentRegistryCore';
import type { InternalUrl } from './ideUrlRouterTypes';

/** 最小 InternalUrl 桩 */
function makeUrl(host: string): InternalUrl {
  return { rawHost: host, hostname: host, href: `history://${host}` } as unknown as InternalUrl;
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
});
