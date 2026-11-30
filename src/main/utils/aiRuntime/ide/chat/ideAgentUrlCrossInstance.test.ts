import {
  IdeAgentUrlHandler,
  setCrossInstanceProvider,
  setIrcSendProvider,
  setSubAgentRecordProvider,
  type CrossInstanceProvider,
  type IrcSendOptions,
  type IrcSendProvider,
} from './ideAgentUrlCore';
import type { CrossInstancePeerView } from '../irc/crossInstanceCore';
import type { SidecarSnapshot } from '../irc/sidecarCore';
import type { InternalUrl, InternalWriteResult } from './ideUrlRouterTypes';

// info 构造 agent URL 桩
function makeUrl(host: string, pathname = '/', search = ''): InternalUrl {
  const pathPart = pathname === '/' ? '' : pathname;
  const queryPart = search ? `?${search}` : '';
  return {
    rawHost: host,
    hostname: host,
    href: `agent://${host}${pathPart}${queryPart}`,
    rawPathname: pathname,
    pathname,
    searchParams: new URLSearchParams(search),
  } as unknown as InternalUrl;
}

// info 构造远端实例视图
function makePeer(pid: number, agents: Array<{ id: string; status: string }> = []): CrossInstancePeerView {
  return { pid, status: 'running', sessionFile: `/s/${pid}.jsonl`, agents };
}

// info 构造跨实例提供方桩
function makeCrossProvider(options?: {
  enabled?: boolean;
  peers?: CrossInstancePeerView[];
  outputs?: Record<string, SidecarSnapshot>;
}): CrossInstanceProvider {
  const peers = options?.peers ?? [];
  const outputs = options?.outputs ?? {};
  return {
    isEnabled: () => options?.enabled ?? true,
    localPid: () => 1001,
    listPeers: () => peers,
    getPeer: (pid) => peers.find((peer) => peer.pid === pid),
    readPeerOutput: async (pid, agentId) => outputs[`${pid}/${agentId}`],
  };
}

// info 构造 IRC 发送提供方桩
function makeIrcProvider(): { provider: IrcSendProvider; calls: Array<{ to: string; options?: IrcSendOptions }> } {
  const calls: Array<{ to: string; options?: IrcSendOptions }> = [];
  return {
    calls,
    provider: {
      resolveSenderId: () => 'main',
      canSend: () => ({ ok: true }),
      canBroadcast: () => ({ ok: true }),
      send: async (_from, to, _body, options) => {
        calls.push({ to, ...(options ? { options } : {}) });
        return { to, outcome: 'injected' };
      },
      broadcastTargets: () => [],
    },
  };
}

// info 取写结果首段文本
function writeText(result: InternalWriteResult): string {
  const first = result.content[0];
  return first && first.type === 'text' ? first.text : '';
}

describe('agent:// 跨实例任务消息', () => {
  afterEach(() => {
    setCrossInstanceProvider(undefined);
    setIrcSendProvider(undefined);
    setSubAgentRecordProvider(undefined);
  });

  it('agent://peers 列出其他实例（含归属 pid）', async () => {
    setCrossInstanceProvider(
      makeCrossProvider({ peers: [makePeer(1002, [{ id: 'sub-1', status: 'idle' }])] }),
    );
    const handler = new IdeAgentUrlHandler();
    const resource = await handler.resolve(makeUrl('peers'));
    expect(resource.content).toContain('本实例：1001');
    expect(resource.content).toContain('agent://1002');
  });

  it('agent://<pid>/<id> 读取远端已发布输出', async () => {
    setCrossInstanceProvider(
      makeCrossProvider({
        peers: [makePeer(1002, [{ id: 'sub-1', status: 'idle' }])],
        outputs: {
          '1002/sub-1': { paths: { md: '/s/sub-1.md', json: '/s/sub-1.json' }, md: '# 结果' },
        },
      }),
    );
    const handler = new IdeAgentUrlHandler();
    const resource = await handler.resolve(makeUrl('1002', '/sub-1'));
    expect(resource.content).toContain('归属：1002/sub-1');
    expect(resource.content).toContain('# 结果');
  });

  it('agent://<pid>/<id>/<json-path> 按 sidecar JSON 提取', async () => {
    setCrossInstanceProvider(
      makeCrossProvider({
        peers: [makePeer(1002, [{ id: 'sub-1', status: 'idle' }])],
        outputs: {
          '1002/sub-1': {
            paths: { md: '/s/sub-1.md', json: '/s/sub-1.json' },
            md: 'ignored',
            json: { reports: [{ data: 'ok' }] },
          },
        },
      }),
    );
    const handler = new IdeAgentUrlHandler();
    const resource = await handler.resolve(makeUrl('1002', '/sub-1/reports/0/data'));
    expect(resource.content).toBe('ok');
    expect(resource.shape).toBe('value');
  });

  it('agent://<pid> 读取实例主代理状态', async () => {
    setCrossInstanceProvider(
      makeCrossProvider({ peers: [makePeer(1002, [{ id: 'sub-1', status: 'running' }])] }),
    );
    const handler = new IdeAgentUrlHandler();
    const resource = await handler.resolve(makeUrl('1002'));
    expect(resource.content).toContain('# 实例 1002');
    expect(resource.content).toContain('agent://1002/sub-1');
  });

  it('不可达实例读取明确失败', async () => {
    setCrossInstanceProvider(makeCrossProvider({ peers: [] }));
    const handler = new IdeAgentUrlHandler();
    await expect(handler.resolve(makeUrl('9999'))).rejects.toThrow(/不可达/);
  });

  it('write agent://<pid> 投递并在回执标注归属', async () => {
    setCrossInstanceProvider(makeCrossProvider({ peers: [makePeer(1002)] }));
    const irc = makeIrcProvider();
    setIrcSendProvider(irc.provider);
    const handler = new IdeAgentUrlHandler();
    const result = await handler.write(makeUrl('1002'), 'hello');
    expect(irc.calls[0]?.to).toBe('1002');
    expect(writeText(result)).toContain('归属：实例 1002');
    expect(result.isError).toBe(false);
  });

  it('write agent://<pid>/<id> 直达远端子代理', async () => {
    setCrossInstanceProvider(makeCrossProvider({ peers: [makePeer(1002, [{ id: 'sub-1', status: 'idle' }])] }));
    const irc = makeIrcProvider();
    setIrcSendProvider(irc.provider);
    const handler = new IdeAgentUrlHandler();
    await handler.write(makeUrl('1002', '/sub-1'), 'reply');
    expect(irc.calls[0]?.to).toBe('1002/sub-1');
  });

  it('write 不可达实例返回错误且零投递', async () => {
    setCrossInstanceProvider(makeCrossProvider({ peers: [] }));
    const irc = makeIrcProvider();
    setIrcSendProvider(irc.provider);
    const handler = new IdeAgentUrlHandler();
    const result = await handler.write(makeUrl('9999'), 'hello');
    expect(result.isError).toBe(true);
    expect(writeText(result)).toContain('不可达');
    expect(irc.calls).toHaveLength(0);
  });

  it('write agent://peers 只读拒绝', async () => {
    setCrossInstanceProvider(makeCrossProvider({ peers: [makePeer(1002)] }));
    const irc = makeIrcProvider();
    setIrcSendProvider(irc.provider);
    const handler = new IdeAgentUrlHandler();
    const result = await handler.write(makeUrl('peers'), 'hello');
    expect(result.isError).toBe(true);
    expect(irc.calls).toHaveLength(0);
  });

  it('跨实例关闭时数字目标降级为本实例投递', async () => {
    setCrossInstanceProvider(makeCrossProvider({ enabled: false }));
    const irc = makeIrcProvider();
    setIrcSendProvider(irc.provider);
    const handler = new IdeAgentUrlHandler();
    const result = await handler.write(makeUrl('1002'), 'hello');
    expect(irc.calls[0]?.to).toBe('1002');
    expect(result.isError).toBe(false);
  });

  it('跨实例关闭时 agent://peers 回退本地解析', async () => {
    setCrossInstanceProvider(makeCrossProvider({ enabled: false }));
    const handler = new IdeAgentUrlHandler();
    await expect(handler.resolve(makeUrl('peers'))).rejects.toThrow(/未注入/);
  });
});
