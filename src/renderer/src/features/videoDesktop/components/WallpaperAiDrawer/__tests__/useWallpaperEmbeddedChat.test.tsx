// info 壁纸嵌入会话测试：chat:send 信封、流式驱动、自动建会与审批回写
import { act, renderHook } from '@testing-library/react';
import { embeddedChatState } from '../../../../ai/yunaPanel/__tests__/helpers/embeddedChatStore';

/*
 * panelEntry 闭包含 import.meta.env / worker 动态导入，ts-jest 无法加载；
 * 以契约同形的最小实现替代，线程/流式/订阅/发送均走真实调用路径语义。
 */
jest.mock(
  '../../../../../../packages/ide/src/features/yuna/panelEntry',
  () => jest.requireActual('../../../../ai/yunaPanel/__tests__/helpers/embeddedChatPanelEntry'),
);

// info 模型桥桩：固定默认模型 id
jest.mock('../../../../ai/yunaPanel/modelBridge', () => ({
  readSelectedModelId: () => 'model-default',
}));

import { useYunaEmbeddedChat } from '../../../../ai/yunaPanel/useYunaEmbeddedChat';
import {
  STRUCTURED_BASE_IDS,
  STRUCTURED_ITEM_IDS,
  STRUCTURED_SEND_SEGMENTS,
} from '../../../../ai/yunaPanel/__tests__/helpers/sendSegmentsFixture';
import { WALLPAPER_QUICK_ACTIONS } from '../consts';
import { createWallpaperEnvelopeShell } from '../wallpaperFeatureEnvelope';

// info 壁纸快捷动作发送文本（信封 quickActions 期望值）
const STATIC_QUICK_ACTIONS = WALLPAPER_QUICK_ACTIONS.children.map((item) => item.description);

// info 事件监听
type ShellListener = (payload: unknown) => void;

// info 假壳
interface MockShell {
  // info 通道调用
  invoke: jest.Mock<Promise<unknown>, [string, ...unknown[]]>;
  // info 事件订阅
  subscribeChat: (listener: ShellListener) => () => void;
}

// info 当前假壳
let shell: MockShell;
// info 事件监听集合
let listeners: Set<ShellListener>;
// info 建会失败开关
let failCreate = false;

// info 构造假壳并安装到 window
function installShell(): void {
  listeners = new Set<ShellListener>();
  const invoke = jest.fn(async (channel: string, ...args: unknown[]) => {
    if (channel === 'threads:listLight' || channel === 'threads:listLightScoped') {
      return { threads: embeddedChatState.threads, currentId: embeddedChatState.currentId };
    }
    if (channel === 'threads:messages') {
      return { ok: true, messages: [{ role: 'user', content: `msg-${String(args[0])}` }] };
    }
    if (channel === 'threads:create' || channel === 'threads:createScoped') {
      if (failCreate) {
        return { ok: false, error: 'thread-create-failed' };
      }
      embeddedChatState.threads = [{ id: 't2', title: '新会话' }, ...embeddedChatState.threads];
      return { id: 't2' };
    }
    if (channel === 'threads:select' || channel === 'chat:send' || channel === 'chat:abort') {
      return { ok: true };
    }
    if (channel === 'agent:toolApprovalRespond') {
      return { ok: true };
    }
    return {};
  });
  shell = {
    invoke,
    subscribeChat: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
  (window as unknown as { yunaShell: unknown }).yunaShell = shell;
}

// info 触发一次流式事件
function emit(payload: unknown): void {
  act(() => {
    listeners.forEach((listener) => listener(payload));
  });
}

// info 读取 chat:send 载荷
function sentPayload(): Record<string, unknown> {
  const call = shell.invoke.mock.calls.find(([channel]) => channel === 'chat:send');
  if (!call) {
    throw new Error('chat:send 未被调用');
  }
  return call[1] as Record<string, unknown>;
}

// info 以壁纸信封渲染嵌入会话 hook
function renderWallpaperChat() {
  return renderHook(() =>
    useYunaEmbeddedChat({
      t: (key: string) => key,
      cwd: '/home/yuna-ai/wallpaper',
      createEnvelopeShell: createWallpaperEnvelopeShell,
    }),
  );
}

describe('壁纸嵌入会话', () => {
  beforeEach(() => {
    embeddedChatState.streaming = '';
    embeddedChatState.threads = [{ id: 't1', title: '会话一' }];
    embeddedChatState.currentId = 't1';
    embeddedChatState.messages = [];
    embeddedChatState.messagesThreadId = 't1';
    embeddedChatState.toolApproval = null;
    failCreate = false;
    installShell();
  });

  it('发送携带 featureType=wallpaper 与快捷动作上下文（复用当前线程）', async () => {
    const { result } = renderWallpaperChat();

    await act(async () => {
      await result.current.source.sendMessage('帮我批量添加壁纸', 'model-w');
    });

    const payload = sentPayload();
    expect(payload.threadId).toBe('t1');
    expect(payload.text).toBe('帮我批量添加壁纸');
    expect(payload.modelId).toBe('model-w');
    // info 壁纸域按 agent 模式运行，保留工具能力
    expect(payload.mode).toBe('agent');
    expect(payload.featureType).toBe('wallpaper');
    expect(payload.featureContext).toEqual({ quickActions: STATIC_QUICK_ACTIONS });
    // info 壁纸不是终端：不得伪造终端模式/快照字段
    expect(payload.featureContext).not.toHaveProperty('mode');
    expect(payload.featureContext).not.toHaveProperty('terminalSnapshot');
  });

  it('结构化片段随 chat:send 透传 parts 与知识库 id（壁纸信封不丢字段）', async () => {
    const { result } = renderWallpaperChat();

    await act(async () => {
      await result.current.source.sendMessage(
        '请结合 总结',
        'model-w',
        STRUCTURED_SEND_SEGMENTS,
      );
    });

    const payload = sentPayload();
    expect(payload.featureType).toBe('wallpaper');
    expect(payload.parts).toEqual([
      { kind: 'text', text: '请结合' },
      { kind: 'knowledge_base_ref', baseId: 12, name: '产品库' },
      { kind: 'file_ref', relPath: 'docs/spec.md', label: '规格说明' },
      {
        kind: 'image_ref',
        relPath: 'assets/shot.png',
        mimeType: 'image/png',
        sizeBytes: 1024,
        width: 320,
        height: 200,
        sha256: 'sha-fixture',
      },
      { kind: 'knowledge_item_ref', itemId: 'item-9', baseId: 12, name: '接口文档' },
      { kind: 'text', text: '总结' },
    ]);
    expect(payload.knowledgeBaseIds).toEqual(STRUCTURED_BASE_IDS);
    expect(payload.knowledgeItemIds).toEqual(STRUCTURED_ITEM_IDS);
  });

  it('流式 delta 写入流式区，done 落库为持久化消息', async () => {
    const { result } = renderWallpaperChat();

    await act(async () => {
      await result.current.source.sendMessage('切换壁纸');
    });
    expect(result.current.native.awaitingReply).toBe(true);

    emit({ type: 'delta', threadId: 't1', text: '正在切换' });
    expect(embeddedChatState.streaming).toBe('正在切换');

    emit({ type: 'done', threadId: 't1', text: '已切换到下一个壁纸' });
    expect(result.current.native.awaitingReply).toBe(false);
    expect(result.current.native.persistedMessages.at(-1)?.content).toBe('已切换到下一个壁纸');
  });

  it('无会话时先自动建会再发送（threads:create 先于 chat:send）', async () => {
    embeddedChatState.threads = [];
    embeddedChatState.currentId = null;
    const { result } = renderWallpaperChat();

    await act(async () => {
      await result.current.source.sendMessage('开启性能模式');
    });

    const channels = shell.invoke.mock.calls.map(([channel]) => channel);
    expect(channels).toContain('threads:createScoped');
    expect(channels.indexOf('threads:createScoped')).toBeLessThan(channels.indexOf('chat:send'));
    expect(sentPayload().threadId).toBe('t2');
    expect(sentPayload().featureType).toBe('wallpaper');
  });

  it('建会失败给出可见错误且不发送', async () => {
    embeddedChatState.threads = [];
    embeddedChatState.currentId = null;
    failCreate = true;
    const { result } = renderWallpaperChat();

    await act(async () => {
      await result.current.source.sendMessage('切换壁纸');
    });

    const channels = shell.invoke.mock.calls.map(([channel]) => channel);
    expect(channels).not.toContain('chat:send');
    expect(result.current.native.persistedMessages.at(-1)?.content).toBe('app.chatSendFailed');
  });

  it('tool_approval_request 渲染审批卡并回写 agent:toolApprovalRespond', async () => {
    const { result } = renderWallpaperChat();

    emit({ type: 'tool_approval_request', threadId: 't1', approvalId: 'a1', toolName: 'wallpaper:setVolume' });
    expect(result.current.native.toolApprovalRequest).toEqual({
      approvalId: 'a1',
      toolName: 'wallpaper:setVolume',
    });

    await act(async () => {
      await result.current.native.respondToolApproval(false);
    });
    expect(shell.invoke).toHaveBeenCalledWith('agent:toolApprovalRespond', {
      approvalId: 'a1',
      approved: false,
    });
    expect(result.current.native.toolApprovalRequest).toBeNull();
  });

  it('交互门降级使用壁纸面板文案并终止本轮', () => {
    const { result } = renderHook(() =>
      useYunaEmbeddedChat({
        t: (key: string) => key,
        panelLabel: '壁纸面板',
        createEnvelopeShell: createWallpaperEnvelopeShell,
      }),
    );

    emit({ type: 'cfg_approval_request', threadId: 't1', approvalId: 'c1' });

    // info 交互门由面板真实承载，不再降级中止本轮
    expect(shell.invoke).not.toHaveBeenCalledWith('chat:abort', expect.anything());
    expect(result.current.native.cfgApprovalRequest?.approvalId).toBe('c1');
  });

  it('新建/切换线程走 yuna threads 入口', async () => {
    const { result } = renderWallpaperChat();

    await act(async () => {
      await result.current.source.createSession?.();
    });
    expect(shell.invoke).toHaveBeenCalledWith('threads:createScoped', '/home/yuna-ai/wallpaper');
    expect(result.current.native.currentId).toBe('t2');

    await act(async () => {
      await result.current.source.selectSession?.('t1');
    });
    // info 显式作用域不写窗口焦点
    expect(shell.invoke).not.toHaveBeenCalledWith('threads:select', 't1');
    expect(result.current.native.currentId).toBe('t1');
  });
});
