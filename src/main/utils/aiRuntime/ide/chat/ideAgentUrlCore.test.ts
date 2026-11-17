import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

import { IdeAgentUrlHandler, setIrcSendProvider, setSubAgentRecordProvider } from './ideAgentUrlCore';
import {
  registerArtifactsDir,
  resetRegisteredArtifactDirsForTests,
} from '../registry/registryHelpersCore';
import { AgentRegistryCore } from '../registry/agentRegistryCore';
import type { InternalUrl, WriteContext } from './ideUrlRouterTypes';

/** 最小 InternalUrl 桩（pathname/searchParams 由 URL 形态必备字段补齐） */
function makeUrl(host: string): InternalUrl {
  return {
    rawHost: host,
    hostname: host,
    href: `agent://${host}`,
    pathname: '/',
    searchParams: new URLSearchParams(),
  } as unknown as InternalUrl;
}

describe('IdeAgentUrlHandler 跨会话磁盘合并', () => {
  let dir = '';

  beforeEach(() => {
    AgentRegistryCore.resetGlobalForTests();
    resetRegisteredArtifactDirsForTests();
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ide-agent-'));
    // info 内存注册表仅含 mem-1
    setSubAgentRecordProvider({
      listTasks: () => [{ id: 'mem-1', title: '内存任务', status: 'completed', result: 'done' }],
      getTask: (taskId) =>
        taskId === 'mem-1' ? { id: 'mem-1', title: '内存任务', status: 'completed', result: 'done' } : undefined,
    });
    // info 磁盘转录：disk-1（内存无）
    fs.writeFileSync(path.join(dir, 'disk-1.md'), 'disk transcript body', 'utf-8');
    registerArtifactsDir(dir);
  });

  afterEach(() => {
    setSubAgentRecordProvider(undefined);
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('索引合并磁盘态：内存无的 agent 也列入', async () => {
    const resource = await new IdeAgentUrlHandler().resolve(makeUrl(''));
    expect(resource.content).toContain('agent://mem-1');
    expect(resource.content).toContain('agent://disk-1');
    expect(resource.content).toContain('磁盘转录');
  });

  it('单任务读取：磁盘转录兜底命中', async () => {
    const resource = await new IdeAgentUrlHandler().resolve(makeUrl('disk-1'));
    expect(resource.content).toContain('disk transcript body');
    expect(resource.content).toContain('磁盘转录');
  });

  it('内存任务优先（不读磁盘）', async () => {
    const resource = await new IdeAgentUrlHandler().resolve(makeUrl('mem-1'));
    expect(resource.content).toContain('done');
  });

  it('内存与磁盘都无 → 抛错', async () => {
    await expect(new IdeAgentUrlHandler().resolve(makeUrl('nope'))).rejects.toThrow();
  });

  it('write agent://<id> 单目标投递（回执四态）', async () => {
    setIrcSendProvider({
      resolveSenderId: () => 'main',
      canSend: () => ({ ok: true }),
      canBroadcast: () => ({ ok: true }),
      send: async (_from, to) => ({ to, outcome: 'injected' }),
      broadcastTargets: () => [],
    });
    const result = await new IdeAgentUrlHandler().write(makeUrl('sub-1'), 'hello', {} as WriteContext);
    expect(JSON.stringify(result)).toContain('injected');
    setIrcSendProvider(undefined);
  });

  it('write agent://all 广播给可见对等方全员', async () => {
    const sent: string[] = [];
    setIrcSendProvider({
      resolveSenderId: () => 'main',
      canSend: () => ({ ok: true }),
      canBroadcast: () => ({ ok: true }),
      send: async (_from, to) => {
        sent.push(to);
        return { to, outcome: 'injected' };
      },
      broadcastTargets: () => ['a', 'b'],
    });
    await new IdeAgentUrlHandler().write(makeUrl('all'), 'hi', {} as WriteContext);
    expect(sent).toEqual(['a', 'b']);
    setIrcSendProvider(undefined);
  });

  it('write 鉴权失败：回执携带 isError（写失败可辨识）', async () => {
    setIrcSendProvider({
      resolveSenderId: () => 'main',
      canSend: () => ({ ok: false, error: 'IRC 未启用' }),
      canBroadcast: () => ({ ok: true }),
      send: async (_from, to) => ({ to, outcome: 'failed' }),
      broadcastTargets: () => [],
    });
    const result = await new IdeAgentUrlHandler().write(makeUrl('sub-1'), 'x', {} as WriteContext);
    expect(JSON.stringify(result)).toContain('IRC 未启用');
    // info 拒绝文本之外必须置错误标记，避免被当作成功投递
    expect(result.isError).toBe(true);
    setIrcSendProvider(undefined);
  });
});
