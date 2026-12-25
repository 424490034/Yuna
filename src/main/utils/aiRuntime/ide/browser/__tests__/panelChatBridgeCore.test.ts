/**
 * @jest-environment node
 */
// info 面板对话桥纯核心单测：入站校验、op 派发、事件映射、生命周期

import {
  buildPanelModelsFromSettings,
  createPanelChatBridgeCore,
  mapChatEventToOutbound,
  parsePanelInboundFrame,
  type PanelChatModel,
  type PanelChatPorts,
  type PanelOutboundFrame,
} from '../panelChatBridgeCore';

/** 构造模型列表 */
function models(): PanelChatModel[] {
  return [{ id: 'm1', provider: 'p', name: 'M1', key: 'p/m1' }];
}

/** 构造注入端口（默认成功实现） */
function makePorts(overrides: Partial<PanelChatPorts> = {}): PanelChatPorts {
  return {
    createThread: jest.fn(async () => ({ sessionKey: 't1' })),
    send: jest.fn(async () => undefined),
    abort: jest.fn(async () => undefined),
    listModels: jest.fn(async () => models()),
    listPastSessions: jest.fn(async () => []),
    ...overrides,
  };
}

describe('parsePanelInboundFrame', () => {
  it('解析合法 open', () => {
    expect(parsePanelInboundFrame({ op: 'open', cwd: '/w', title: 'T', tabIds: [1, 2] })).toEqual({
      op: 'open',
      cwd: '/w',
      title: 'T',
      tabIds: [1, 2],
    });
  });

  it('open 缺 cwd 以空串补全，缺 title 拒绝', () => {
    expect(parsePanelInboundFrame({ op: 'open', title: 'T' })).toEqual({
      op: 'open',
      cwd: '',
      title: 'T',
    });
    expect(parsePanelInboundFrame({ op: 'open', cwd: '/w' })).toBeNull();
  });

  it('解析合法 send 并保留标签上下文', () => {
    expect(
      parsePanelInboundFrame({
        op: 'send',
        sessionKey: 'k',
        text: 'hi',
        tabContext: { tabId: 7, url: 'u' },
      }),
    ).toEqual({ op: 'send', sessionKey: 'k', text: 'hi', tabContext: { tabId: 7, url: 'u' } });
  });

  it('解析 send 的模型键', () => {
    expect(
      parsePanelInboundFrame({ op: 'send', sessionKey: 'k', text: 'hi', model: 'p/m' }),
    ).toEqual({ op: 'send', sessionKey: 'k', text: 'hi', model: 'p/m' });
  });

  it('解析 send 的图片附件并丢弃非法项', () => {
    expect(
      parsePanelInboundFrame({
        op: 'send',
        sessionKey: 'k',
        text: 'hi',
        images: [
          { data: 'AAAA', mimeType: 'image/png' },
          { data: '', mimeType: 'image/png' },
          { data: 'BBBB', mimeType: 'text/plain' },
          { nope: true },
        ],
      }),
    ).toEqual({
      op: 'send',
      sessionKey: 'k',
      text: 'hi',
      images: [{ data: 'AAAA', mimeType: 'image/png' }],
    });
  });

  it('无合法图片时不带 images 字段', () => {
    expect(
      parsePanelInboundFrame({ op: 'send', sessionKey: 'k', text: 'hi', images: [{ data: '' }] }),
    ).toEqual({ op: 'send', sessionKey: 'k', text: 'hi' });
  });

  it('解析 send 的上传图片', () => {
    expect(
      parsePanelInboundFrame({
        op: 'send',
        sessionKey: 'k',
        text: 'hi',
        uploads: [{ data: 'AA', mimeType: 'image/jpeg' }],
      }),
    ).toEqual({
      op: 'send',
      sessionKey: 'k',
      text: 'hi',
      uploads: [{ data: 'AA', mimeType: 'image/jpeg' }],
    });
  });

  it('拒绝空文本 send', () => {
    expect(parsePanelInboundFrame({ op: 'send', sessionKey: 'k', text: '' })).toBeNull();
  });

  it('解析 cancel / models', () => {
    expect(parsePanelInboundFrame({ op: 'cancel', sessionKey: 'k' })).toEqual({
      op: 'cancel',
      sessionKey: 'k',
    });
    expect(parsePanelInboundFrame({ op: 'models' })).toEqual({ op: 'models' });
  });

  it('pastSessions 允许缺省 cwds', () => {
    expect(parsePanelInboundFrame({ op: 'pastSessions' })).toEqual({ op: 'pastSessions', cwds: [] });
    expect(parsePanelInboundFrame({ op: 'pastSessions', cwds: ['/w'] })).toEqual({
      op: 'pastSessions',
      cwds: ['/w'],
    });
  });

  it('拒绝未知 op 与非对象', () => {
    expect(parsePanelInboundFrame({ op: 'nope' })).toBeNull();
    expect(parsePanelInboundFrame(null)).toBeNull();
    expect(parsePanelInboundFrame('x')).toBeNull();
  });
});

describe('mapChatEventToOutbound', () => {
  const owned = new Set(['t1']);

  it('映射文本与思考增量', () => {
    expect(mapChatEventToOutbound({ type: 'delta', threadId: 't1', text: 'a' }, owned)).toEqual({
      op: 'delta',
      sessionKey: 't1',
      text: 'a',
      kind: 'text',
    });
    expect(
      mapChatEventToOutbound({ type: 'thinking_delta', threadId: 't1', text: 't' }, owned),
    ).toEqual({ op: 'delta', sessionKey: 't1', text: 't', kind: 'thinking' });
  });

  it('映射 done 完成/中断', () => {
    expect(mapChatEventToOutbound({ type: 'done', threadId: 't1', text: '' }, owned)).toEqual({
      op: 'done',
      sessionKey: 't1',
      status: 'completed',
    });
    expect(
      mapChatEventToOutbound(
        { type: 'done', threadId: 't1', text: '', terminalStatus: 'aborted' },
        owned,
      ),
    ).toEqual({ op: 'done', sessionKey: 't1', status: 'aborted' });
  });

  it('映射 error 消息', () => {
    expect(
      mapChatEventToOutbound({ type: 'error', threadId: 't1', message: 'boom' }, owned),
    ).toEqual({ op: 'error', sessionKey: 't1', message: 'boom' });
  });

  it('忽略非本会话事件与未知类型', () => {
    expect(mapChatEventToOutbound({ type: 'delta', threadId: 'other', text: 'x' }, owned)).toBeNull();
    expect(mapChatEventToOutbound({ type: 'unknown', threadId: 't1' }, owned)).toBeNull();
    expect(mapChatEventToOutbound(null, owned)).toBeNull();
  });

  it('tool_result 携带 result/success', () => {
    expect(
      mapChatEventToOutbound(
        {
          type: 'tool_result',
          threadId: 't1',
          toolCallId: 'tc1',
          name: 'edit_file',
          result: '已修改',
          success: true,
        },
        owned,
      ),
    ).toEqual({
      op: 'tool',
      sessionKey: 't1',
      status: 'result',
      id: 'tc1',
      name: 'edit_file',
      result: '已修改',
      success: true,
    });
  });

  it('tool_render_details 映射为 toolDetail', () => {
    const details = { changes: [{ path: 'a.ts', additions: 1, deletions: 1, diff: '@@ -1 +1 @@' }] };
    expect(
      mapChatEventToOutbound(
        { type: 'tool_render_details', threadId: 't1', toolCallId: 'tc1', name: 'edit_file', details },
        owned,
      ),
    ).toEqual({ op: 'toolDetail', sessionKey: 't1', id: 'tc1', name: 'edit_file', details });
  });

  it('tool_input_delta 映射为 toolInput', () => {
    expect(
      mapChatEventToOutbound(
        {
          type: 'tool_input_delta',
          threadId: 't1',
          toolCallId: 'tc1',
          name: 'edit_file',
          partialJson: '{"path":',
          index: 0,
        },
        owned,
      ),
    ).toEqual({
      op: 'toolInput',
      sessionKey: 't1',
      id: 'tc1',
      name: 'edit_file',
      partialJson: '{"path":',
    });
  });
});

describe('createPanelChatBridgeCore', () => {
  it('open 建会话并回 ready + models', async () => {
    const out: PanelOutboundFrame[] = [];
    const ports = makePorts();
    const core = createPanelChatBridgeCore(ports, (f) => out.push(f));
    await core.handleInboundFrame({ op: 'open', cwd: '/w', title: 'T' });
    expect(ports.createThread).toHaveBeenCalledWith({ cwd: '/w', title: 'T' });
    expect(core.hasSession('t1')).toBe(true);
    expect(out).toEqual([{ op: 'ready', sessionKey: 't1', models: models() }]);
  });

  it('open 回传专属工作区根', async () => {
    const out: PanelOutboundFrame[] = [];
    const ports = makePorts({
      createThread: jest.fn(async () => ({ sessionKey: 't1', workspaceRoot: '/ws' })),
    });
    const core = createPanelChatBridgeCore(ports, (f) => out.push(f));
    await core.handleInboundFrame({ op: 'open', cwd: '', title: 'T' });
    expect(out).toEqual([
      { op: 'ready', sessionKey: 't1', models: models(), workspaceRoot: '/ws' },
    ]);
  });

  it('open 携带 resume 时透传给建线程', async () => {
    const ports = makePorts();
    const core = createPanelChatBridgeCore(ports, () => undefined);
    await core.handleInboundFrame({ op: 'open', cwd: '', title: 'T', resume: 'thread-1' });
    expect(ports.createThread).toHaveBeenCalledWith({ cwd: '', title: 'T', resume: 'thread-1' });
  });

  it('open 回传主题', async () => {
    const out: PanelOutboundFrame[] = [];
    const ports = makePorts({ getTheme: () => ({ mode: 'light' }) });
    const core = createPanelChatBridgeCore(ports, (f) => out.push(f));
    await core.handleInboundFrame({ op: 'open', cwd: '/w', title: 'T' });
    expect(out).toEqual([{ op: 'ready', sessionKey: 't1', models: models(), theme: { mode: 'light' } }]);
  });

  it('pushTheme 推送主题帧', () => {
    const out: PanelOutboundFrame[] = [];
    const core = createPanelChatBridgeCore(makePorts(), (f) => out.push(f));
    core.pushTheme({ mode: 'dark', accent: '#111' });
    expect(out).toEqual([{ op: 'theme', mode: 'dark', accent: '#111' }]);
  });

  it('pastSessions 请求回历史会话列表', async () => {
    const out: PanelOutboundFrame[] = [];
    const sessions = [{ id: 't1', cwd: '/w', title: 'T', prompt: 'p', modified: 1 }];
    const ports = makePorts({ listPastSessions: jest.fn(async () => sessions) });
    const core = createPanelChatBridgeCore(ports, (f) => out.push(f));
    await core.handleInboundFrame({ op: 'pastSessions', cwds: ['/w'] });
    expect(ports.listPastSessions).toHaveBeenCalledWith({ cwds: ['/w'] });
    expect(out).toEqual([{ op: 'pastSessions', sessions }]);
  });

  it('send 未知会话回 error，已知会话转发端口', async () => {
    const out: PanelOutboundFrame[] = [];
    const ports = makePorts();
    const core = createPanelChatBridgeCore(ports, (f) => out.push(f));
    await core.handleInboundFrame({ op: 'send', sessionKey: 'ghost', text: 'x' });
    expect(out).toEqual([{ op: 'error', sessionKey: 'ghost', message: '会话不存在' }]);
    await core.handleInboundFrame({ op: 'open', cwd: '/w', title: 'T' });
    out.length = 0;
    await core.handleInboundFrame({ op: 'send', sessionKey: 't1', text: 'x' });
    expect(ports.send).toHaveBeenCalledWith({ sessionKey: 't1', text: 'x' });
  });

  it('cancel 已拥有会话触发 abort', async () => {
    const ports = makePorts();
    const core = createPanelChatBridgeCore(ports, () => undefined);
    await core.handleInboundFrame({ op: 'open', cwd: '/w', title: 'T' });
    await core.handleInboundFrame({ op: 'cancel', sessionKey: 't1' });
    expect(ports.abort).toHaveBeenCalledWith('t1');
  });

  it('models 请求回模型列表', async () => {
    const out: PanelOutboundFrame[] = [];
    const core = createPanelChatBridgeCore(makePorts(), (f) => out.push(f));
    await core.handleInboundFrame({ op: 'models' });
    expect(out).toEqual([{ op: 'models', models: models() }]);
  });

  it('onChatEvent 路由本会话事件到 sink', async () => {
    const out: PanelOutboundFrame[] = [];
    const core = createPanelChatBridgeCore(makePorts(), (f) => out.push(f));
    await core.handleInboundFrame({ op: 'open', cwd: '/w', title: 'T' });
    out.length = 0;
    core.onChatEvent({ type: 'delta', threadId: 't1', text: 'a' });
    core.onChatEvent({ type: 'delta', threadId: 'other', text: 'b' });
    expect(out).toEqual([{ op: 'delta', sessionKey: 't1', text: 'a', kind: 'text' }]);
  });

  it('dispose 后不再出站', async () => {
    const out: PanelOutboundFrame[] = [];
    const core = createPanelChatBridgeCore(makePorts(), (f) => out.push(f));
    core.dispose();
    await core.handleInboundFrame({ op: 'models' });
    expect(out).toEqual([]);
    expect(core.hasSession('t1')).toBe(false);
  });
});

describe('buildPanelModelsFromSettings', () => {
  it('非对象快照返回空列表', () => {
    expect(buildPanelModelsFromSettings(null)).toEqual([]);
    expect(buildPanelModelsFromSettings('x')).toEqual([]);
    expect(buildPanelModelsFromSettings(undefined)).toEqual([]);
  });

  it('按条目与提供商构建面板模型（key=id，provider 取展示名）', () => {
    const settings = {
      models: {
        providers: [
          { id: 'local-a', displayName: '本地A' },
          { id: 'ocp-996', displayName: '996-ai' },
        ],
        entries: [
          { id: 'e1', providerId: 'local-a', displayName: '模型一', requestName: 'm-one' },
          { id: 'ocm-996-deepseek', providerId: 'ocp-996', displayName: '', requestName: 'deepseek' },
        ],
      },
    };
    expect(buildPanelModelsFromSettings(settings)).toEqual([
      { id: 'e1', key: 'e1', name: '模型一', provider: '本地A' },
      { id: 'ocm-996-deepseek', key: 'ocm-996-deepseek', name: 'deepseek', provider: '996-ai' },
    ]);
  });

  it('跳过展示名与请求名均为空的脏条目与重复 id', () => {
    const settings = {
      models: {
        providers: [],
        entries: [
          { id: 'e1', providerId: 'p', displayName: '', requestName: '' },
          { id: 'e2', providerId: 'p', displayName: 'E2', requestName: 'e2' },
          { id: 'e2', providerId: 'p', displayName: 'E2 重复', requestName: 'e2' },
        ],
      },
    };
    expect(buildPanelModelsFromSettings(settings)).toEqual([
      { id: 'e2', key: 'e2', name: 'E2', provider: '' },
    ]);
  });

  it('models 域缺失返回空列表', () => {
    expect(buildPanelModelsFromSettings({ ui: {} })).toEqual([]);
  });
});
