/**
 * VoiceDiscussionModal 组件族测试（Task 13）：引导页读写 / 开始按钮 loading 防重 / 讨论窗直入 / 字幕开关 /
 * 深度菜单 setDepth / 结束按钮与 converging loading / PendingCard 确认 / MiniPill /
 * asr-error 重试行（err- 前缀剥离）/ 麦克风静音 / brief-ready 回调与自动关闭 / 错误红条 / 附件上行 loading。
 * useDiscussionClient 全量替身注入，模态挂载 #root 容器。
 */
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import React from 'react';
import { MessageChannel as NodeMessageChannel } from 'worker_threads';
import type { DesignBrief, DiscussionMessage, DiscussionSnapshot, PendingFrameChange } from '../../../../../../../agent-chat/src/vendor/shared/ide/discussionSettings';
import { I18nProvider } from '../../../../../../../agent-chat/src/i18n';
import type { DiscussionClientApi } from '../../../../../../../agent-chat/src/voice-discussion/types/discussionClient';
import { VoiceDiscussionModal } from '../../../../../../../agent-chat/src/voice-discussion/components/VoiceDiscussionModal';

// info MessageChannel polyfill（jsdom 未提供，antd 调度依赖）
if (typeof globalThis.MessageChannel === 'undefined') {
  globalThis.MessageChannel = NodeMessageChannel as unknown as typeof MessageChannel;
}

// info 放宽单测超时（antd 渲染与异步 effect 竞争余量）
jest.setTimeout(60000);

// info 会话客户端 hook 替身：模态全量消费其状态与指令
jest.mock('../../../../../../../agent-chat/src/voice-discussion/hooks/useDiscussionClient', () => ({
  useDiscussionClient: jest.fn(),
}));

import { useDiscussionClient } from '../../../../../../../agent-chat/src/voice-discussion/hooks/useDiscussionClient';

/** 客户端 hook mock 引用 */
const useDiscussionClientMock = useDiscussionClient as jest.Mock;

/** 构造 pending 变更 */
function makePending(): PendingFrameChange {
  return { id: 'chg-1', oldQuestion: '旧问题', newQuestion: '新问题', status: 'pending' };
}

/** 构造 Design Brief */
function makeBrief(): DesignBrief {
  return { sessionId: 'disc-1', markdown: '# Brief', rootQuestion: '根问题', changeCount: 0, injected: false, checkpointPath: 'cp.md' };
}

/** 构造会话快照（内嵌 Brief 视图 resume 定向测试用） */
function makeSnapshot(overrides: Partial<DiscussionSnapshot> = {}): DiscussionSnapshot {
  return {
    sessionId: 'disc-1',
    phase: 'brief-ready',
    depth: 2,
    elapsedSec: 0,
    messages: [],
    rail: { focus: '', rootQuestion: '未锁定', you: '', understanding: '', advice: '', persisted: false },
    pending: null,
    epoch: 0,
    brief: null,
    muted: false,
    moderatorOn: false,
    interruptOn: true,
    modelLabel: 'test-model',
    ...overrides,
  };
}

/** 构造消息 */
function makeMessage(overrides: Partial<DiscussionMessage>): DiscussionMessage {
  return { id: 'm1', role: 'user', kind: 'text', text: '你好', ...overrides };
}

/** 构造客户端替身（状态 + 指令全 jest.fn，便于逐用例断言） */
function makeClient(overrides: Partial<DiscussionClientApi> = {}): DiscussionClientApi {
  return {
    snapshot: null,
    phase: 'listening',
    elapsedSec: 0,
    messages: [],
    streamingText: '',
    agentWorking: false,
    agentWorkingSpeaker: null,
    moderatorRoster: null,
    moderatorOn: false,
    interruptOn: true,
    rail: { focus: '', rootQuestion: '未锁定', you: '', understanding: '', advice: '', persisted: false },
    pending: null,
    brief: null,
    minimized: false,
    hasPendingScrollTarget: false,
    muted: false,
    error: null,
    recording: true,
    volumeRef: { current: 0 },
    speaking: false,
    progressSentenceId: -1,
    start: jest.fn().mockResolvedValue(undefined),
    resume: jest.fn().mockResolvedValue(true),
    end: jest.fn().mockResolvedValue(undefined),
    finish: jest.fn().mockResolvedValue(undefined),
    cancel: jest.fn(),
    close: jest.fn(),
    setDepth: jest.fn().mockResolvedValue(undefined),
    setMuted: jest.fn().mockResolvedValue(undefined),
    setModerator: jest.fn().mockResolvedValue(undefined),
    setInterrupt: jest.fn().mockResolvedValue(undefined),
    confirmPending: jest.fn().mockResolvedValue(undefined),
    minimize: jest.fn(),
    restore: jest.fn().mockReturnValue(false),
    uploadSegment: jest.fn(),
    sendVad: jest.fn(),
    retrySegment: jest.fn().mockReturnValue(true),
    sendAttachment: jest.fn().mockResolvedValue(undefined),
    ...overrides,
  };
}

/** 渲染模态（open 可控 + rerender 支持，I18nProvider 包裹） */
function renderModal(
  props: {
    onBriefReady?: (brief: DesignBrief) => void;
    onClose?: () => void;
    initialResume?: boolean;
    onSendText?: (text: string) => void | Promise<void>;
  } = {},
): { rerenderOpen: (open: boolean) => void } {
  const utils = render(
    <I18nProvider>
      <VoiceDiscussionModal
        open
        onClose={props.onClose ?? jest.fn()}
        onBriefReady={props.onBriefReady}
        initialResume={props.initialResume}
        onSendText={props.onSendText}
      />
    </I18nProvider>,
  );
  return {
    /** open false→true 切换（恒挂载语义：组件不卸载仅切 open） */
    rerenderOpen: (open: boolean) => {
      utils.rerender(
        <I18nProvider>
          <VoiceDiscussionModal
            open={open}
            onClose={props.onClose ?? jest.fn()}
            onBriefReady={props.onBriefReady}
            initialResume={props.initialResume}
            onSendText={props.onSendText}
          />
        </I18nProvider>,
      );
    },
  };
}

/** settings:get 替身（shell.invoke mock） */
const shellInvoke = jest.fn();

beforeEach(() => {
  // info #root 容器：EditorThemeModal 挂载点（入口相同）
  document.body.innerHTML = '<div id="root"></div>';
  shellInvoke.mockReset();
  shellInvoke.mockResolvedValue({});
  (window as unknown as { yunaShell?: unknown }).yunaShell = { invoke: shellInvoke };
  useDiscussionClientMock.mockReset();
  useDiscussionClientMock.mockReturnValue(makeClient());
});

afterEach(() => {
  delete (window as unknown as { yunaShell?: unknown }).yunaShell;
});

describe('VoiceDiscussionModal', () => {
  it('guideSeen=false → 引导页；点开始讨论 → client.start + 引导标记 settings:set', async () => {
    renderModal();

    // info 引导页可见
    expect(await screen.findByText('开始讨论')).toBeInTheDocument();

    fireEvent.click(screen.getByText('开始讨论'));

    await waitFor(() => {
      expect(useDiscussionClientMock.mock.results[0]?.value.start).toHaveBeenCalledTimes(1);
    });
    expect(shellInvoke).toHaveBeenCalledWith('settings:set', { discussionVoice: { guideSeen: true } });
  });

  it('开始按钮防重：start 挂起期间双击只触发一次 start，resolve 后恢复可点', async () => {
    // info start 挂起：模拟异步进行中
    let resolveStart!: () => void;
    const pendingStart = new Promise<void>((resolve) => {
      resolveStart = resolve;
    });
    useDiscussionClientMock.mockReturnValue(makeClient({ start: jest.fn().mockReturnValue(pendingStart) }));

    renderModal();
    const startBtn = (await screen.findByText('开始讨论')).closest('button') as HTMLButtonElement;

    // info 双击：第一次触发 start，第二次被 starting 守卫拦截
    fireEvent.click(startBtn);
    fireEvent.click(startBtn);
    const client = useDiscussionClientMock.mock.results[0]?.value as DiscussionClientApi;
    expect(client.start).toHaveBeenCalledTimes(1);
    // info 按钮进入 loading/disabled 态
    expect(startBtn.className).toContain('is-loading');
    expect(startBtn).toBeDisabled();

    // info start resolve 后切讨论窗（引导按钮卸载，loading 解除）
    resolveStart();
    await screen.findByText('结束');
    expect(client.start).toHaveBeenCalledTimes(1);
  });

  it('guideSeen=true → 直达讨论窗并自动 start 会话（顶栏计时器 + 结束按钮）', async () => {
    shellInvoke.mockResolvedValue({ discussionVoice: { guideSeen: true } });
    const client = makeClient({ phase: 'idle' });
    useDiscussionClientMock.mockReturnValue(client);

    renderModal();

    // info 引导页不出现，讨论窗直接可见
    await waitFor(() => {
      expect(screen.queryByText('开始讨论')).not.toBeInTheDocument();
    });
    expect(screen.getByText('结束')).toBeInTheDocument();
    expect(screen.getByText('00:00')).toBeInTheDocument();
    // info 直入无会话（计时器/采音/SSE 全停）→ 自动 start 拉起全链路
    await waitFor(() => {
      expect(client.start).toHaveBeenCalledTimes(1);
    });
  });

  it('guideSeen=true 直入自动 start 失败 → 回退引导页（下次走手动开始）', async () => {
    shellInvoke.mockResolvedValue({ discussionVoice: { guideSeen: true } });
    useDiscussionClientMock.mockReturnValue(
      makeClient({ phase: 'idle', start: jest.fn().mockRejectedValue(new Error('会话启动失败')) }),
    );

    renderModal();

    // info 自动 start 失败：回退引导页兜底
    expect(await screen.findByText('开始讨论')).toBeInTheDocument();
  });

  it('字幕开关切换 VoiceStage/SubtitleFlow（默认关）', async () => {
    shellInvoke.mockResolvedValue({ discussionVoice: { guideSeen: true } });

    renderModal();

    // info 默认字幕关：粒子球空态可见
    await screen.findByText('结束');
    expect(screen.getByText('请说，我在听...')).toBeInTheDocument();

    // info 开启字幕 → 字幕流（空态消失）
    fireEvent.click(screen.getByTitle('开启字幕'));
    expect(screen.queryByText('请说，我在听...')).not.toBeInTheDocument();

    // info 再次关闭 → 空态回归
    fireEvent.click(screen.getByTitle('关闭字幕'));
    expect(screen.getByText('请说，我在听...')).toBeInTheDocument();
  });

  it('深度菜单选择 → setDepth(1/3) 调用', async () => {
    shellInvoke.mockResolvedValue({ discussionVoice: { guideSeen: true } });

    renderModal();
    await screen.findByText('结束');

    // info 选轻量 → setDepth(1)
    fireEvent.click(screen.getByTitle('讨论深度'));
    fireEvent.click(screen.getByText('轻量'));
    const client = useDiscussionClientMock.mock.results[0]?.value as DiscussionClientApi;
    expect(client.setDepth).toHaveBeenCalledWith(1);

    // info 再开菜单选深度 → setDepth(3)
    fireEvent.click(screen.getByTitle('讨论深度'));
    fireEvent.click(screen.getByText('深度'));
    expect(client.setDepth).toHaveBeenCalledWith(3);
  });

  it('结束按钮 → 弹二次确认；确认生成卡片 → client.end；converging 时 loading', async () => {
    shellInvoke.mockResolvedValue({ discussionVoice: { guideSeen: true } });

    const { unmount } = render(
      <I18nProvider>
        <VoiceDiscussionModal open onClose={jest.fn()} />
      </I18nProvider>,
    );
    await screen.findByText('结束');
    const client = useDiscussionClientMock.mock.results[0]?.value as DiscussionClientApi;

    fireEvent.click(screen.getByText('结束'));
    // info 结束前先弹二次确认（尚未直接调用 end）
    expect(client.end).not.toHaveBeenCalled();
    expect(await screen.findByText('是否根据本次讨论生成设计简报卡片？')).toBeInTheDocument();
    fireEvent.click(screen.getByText('生成卡片并结束'));
    expect(client.end).toHaveBeenCalledTimes(1);
    unmount();

    // info converging 阶段 → 结束按钮 loading 态
    useDiscussionClientMock.mockReturnValue(makeClient({ phase: 'converging' }));
    const second = render(
      <I18nProvider>
        <VoiceDiscussionModal open onClose={jest.fn()} />
      </I18nProvider>,
    );
    await screen.findByText('结束');
    const endBtn = screen.getByText('结束').closest('button');
    expect(endBtn?.className).toContain('is-loading');
    expect(endBtn).toBeDisabled();
    second.unmount();
  });

  it('结束二次确认：取消继续讨论；结束但不生成卡片 → client.finish + 关闭且不回调 Brief', async () => {
    shellInvoke.mockResolvedValue({ discussionVoice: { guideSeen: true } });
    const onBriefReady = jest.fn();
    const onClose = jest.fn();
    render(
      <I18nProvider>
        <VoiceDiscussionModal open onClose={onClose} onBriefReady={onBriefReady} />
      </I18nProvider>,
    );
    await screen.findByText('结束');
    const client = useDiscussionClientMock.mock.results[0]?.value as DiscussionClientApi;

    // info 第一次打开确认后取消：不调用 end/finish，弹窗关闭
    fireEvent.click(screen.getByText('结束'));
    await screen.findByText('是否根据本次讨论生成设计简报卡片？');
    fireEvent.click(screen.getByRole('button', { name: /取\s*消/ }));
    await waitFor(() => {
      expect(screen.queryByText('是否根据本次讨论生成设计简报卡片？')).not.toBeInTheDocument();
    });
    expect(client.end).not.toHaveBeenCalled();
    expect(client.finish).not.toHaveBeenCalled();

    // info 第二次选择结束但不生成卡片：调用 finish + 本地关闭，不产生 Brief
    fireEvent.click(screen.getByText('结束'));
    await screen.findByText('是否根据本次讨论生成设计简报卡片？');
    fireEvent.click(screen.getByText('结束但不生成卡片'));
    await waitFor(() => {
      expect(client.finish).toHaveBeenCalledTimes(1);
    });
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(client.close).toHaveBeenCalledTimes(1);
    expect(onBriefReady).not.toHaveBeenCalled();
  });

  it('PendingCard ✓/✗ → confirmPending(changeId, true/false)', async () => {
    shellInvoke.mockResolvedValue({ discussionVoice: { guideSeen: true } });
    useDiscussionClientMock.mockReturnValue(makeClient({ pending: makePending() }));

    renderModal();
    await screen.findByText('结束');
    // info PendingCard 在字幕流内：默认字幕关，先开启字幕再断言
    fireEvent.click(screen.getByTitle('开启字幕'));
    await screen.findByText('待确认的根问题变更');
    const client = useDiscussionClientMock.mock.results[0]?.value as DiscussionClientApi;

    fireEvent.click(screen.getByTitle('接受'));
    expect(client.confirmPending).toHaveBeenCalledWith('chg-1', true);
    // info 确认请求期间双按钮禁用，待 Promise 收尾后再点拒绝
    await waitFor(() => expect(screen.getByTitle('拒绝')).not.toBeDisabled());

    fireEvent.click(screen.getByTitle('拒绝'));
    expect(client.confirmPending).toHaveBeenCalledWith('chg-1', false);
    await waitFor(() => expect(screen.getByTitle('拒绝')).not.toBeDisabled());
  });

  it('MiniPill 显示 mm:ss 与 pending 徽标；点击 → restore', async () => {
    useDiscussionClientMock.mockReturnValue(
      makeClient({ minimized: true, elapsedSec: 125, pending: makePending() }),
    );

    renderModal();

    // info 胶囊可见：时长 02:05 + 讨论中文案 + pending 徽标
    expect(screen.getByText('语音讨论中')).toBeInTheDocument();
    expect(screen.getByText('02:05')).toBeInTheDocument();
    expect(screen.getByText('1')).toBeInTheDocument();
    const client = useDiscussionClientMock.mock.results[0]?.value as DiscussionClientApi;

    fireEvent.click(screen.getByText('语音讨论中'));
    expect(client.restore).toHaveBeenCalledTimes(1);
  });

  it('asr-error 消息渲染重试行 → retrySegment("seg-1")（err- 前缀剥离）', async () => {
    shellInvoke.mockResolvedValue({ discussionVoice: { guideSeen: true } });
    useDiscussionClientMock.mockReturnValue(
      makeClient({
        messages: [makeMessage({ id: 'err-seg-1', text: '[识别失败] 网络超时' })],
      }),
    );

    renderModal();
    await screen.findByText('结束');
    // info 重试行在字幕流内：默认字幕关，先开启字幕再断言
    fireEvent.click(screen.getByTitle('开启字幕'));
    await screen.findByText('[识别失败] 网络超时');
    const client = useDiscussionClientMock.mock.results[0]?.value as DiscussionClientApi;

    fireEvent.click(screen.getByText('重试'));
    expect(client.retrySegment).toHaveBeenCalledWith('seg-1');
  });

  it('麦克风按钮 → setMuted 切换图标态', async () => {
    shellInvoke.mockResolvedValue({ discussionVoice: { guideSeen: true } });

    const first = render(
      <I18nProvider>
        <VoiceDiscussionModal open onClose={jest.fn()} />
      </I18nProvider>,
    );
    await screen.findByText('结束');
    const client = useDiscussionClientMock.mock.results[0]?.value as DiscussionClientApi;

    // info 点击 → setMuted(true)
    fireEvent.click(screen.getByTitle('麦克风'));
    expect(client.setMuted).toHaveBeenCalledWith(true);
    first.unmount();

    // info muted 态 → 按钮带斜线标识类
    useDiscussionClientMock.mockReturnValue(makeClient({ muted: true }));
    const second = render(
      <I18nProvider>
        <VoiceDiscussionModal open onClose={jest.fn()} />
      </I18nProvider>,
    );
    await screen.findByText('结束');
    expect(screen.getByTitle('麦克风').className).toContain('is-muted');
    second.unmount();
  });

  it('主持人按钮：moderatorOn=true 时高亮，点击发出 setModerator(false)（Task 3.3）', async () => {
    shellInvoke.mockResolvedValue({ discussionVoice: { guideSeen: true } });
    // info 开启态渲染 → 按钮 is-on + title 切换
    useDiscussionClientMock.mockReturnValue(makeClient({ moderatorOn: true }));
    const first = render(
      <I18nProvider>
        <VoiceDiscussionModal open onClose={jest.fn()} />
      </I18nProvider>,
    );
    await screen.findByText('结束');
    expect(screen.getByTitle('主持人模式（开启中）').className).toContain('is-on');
    first.unmount();

    // info 关闭态 → 点击发出 setModerator(true)
    const client2 = makeClient({ moderatorOn: false });
    useDiscussionClientMock.mockReturnValue(client2);
    const second = render(
      <I18nProvider>
        <VoiceDiscussionModal open onClose={jest.fn()} />
      </I18nProvider>,
    );
    await screen.findByText('结束');
    fireEvent.click(screen.getByTitle('主持人模式（点击开启）'));
    expect(client2.setModerator).toHaveBeenCalledWith(true);
    second.unmount();
  });

  it('主持人模式渲染本轮角色状态条', async () => {
    shellInvoke.mockResolvedValue({ discussionVoice: { guideSeen: true } });
    useDiscussionClientMock.mockReturnValue(
      makeClient({
        moderatorOn: true,
        moderatorRoster: [
          { speaker: { id: 'moderator', name: '主持人', roleType: 'moderator' }, status: 'analyzing' },
          { speaker: { id: 'fe1', name: '前端专家', roleType: 'frontend' }, status: 'thinking' },
        ],
      }),
    );
    render(
      <I18nProvider>
        <VoiceDiscussionModal open onClose={jest.fn()} />
      </I18nProvider>,
    );
    await screen.findByText('结束');
    expect(screen.getByText('主持人')).toBeInTheDocument();
    expect(screen.getByText('前端专家')).toBeInTheDocument();
    expect(screen.getByText('分析中')).toBeInTheDocument();
    expect(screen.getByText('思考中')).toBeInTheDocument();
  });

  it('结束按钮发起的 brief-ready → onBriefReady 回调被调 + 模态关闭（end 流程标记）', async () => {
    shellInvoke.mockResolvedValue({ discussionVoice: { guideSeen: true } });
    // info 第一渲染态 listening（讨论窗），点结束后推进为 brief-ready
    let currentClient = makeClient({ phase: 'listening' });
    useDiscussionClientMock.mockImplementation(() => currentClient);
    const onBriefReady = jest.fn();
    const onClose = jest.fn();
    const utils = render(
      <I18nProvider>
        <VoiceDiscussionModal open onClose={onClose} onBriefReady={onBriefReady} />
      </I18nProvider>,
    );
    await screen.findByText('结束');

    // info 点结束（弹确认）→ 确认生成卡片 → 状态推进 brief-ready
    fireEvent.click(screen.getByText('结束'));
    await screen.findByText('是否根据本次讨论生成设计简报卡片？');
    fireEvent.click(screen.getByText('生成卡片并结束'));
    currentClient = makeClient({ phase: 'brief-ready', brief: makeBrief() });
    utils.rerender(
      <I18nProvider>
        <VoiceDiscussionModal open onClose={onClose} onBriefReady={onBriefReady} />
      </I18nProvider>,
    );

    await waitFor(() => {
      expect(onBriefReady).toHaveBeenCalledWith(makeBrief());
    });
    expect(onClose).toHaveBeenCalledTimes(1);
    // info 关闭前调用 client.close 清全会话状态
    expect(currentClient.close).toHaveBeenCalledTimes(1);
  });

  it('resume 命中的 brief-ready（无 end 流程）→ 切内嵌 Brief 卡视图（I3）', async () => {
    shellInvoke.mockResolvedValue({ discussionVoice: { guideSeen: true } });
    useDiscussionClientMock.mockReturnValue(makeClient({ phase: 'brief-ready', brief: makeBrief() }));
    const onBriefReady = jest.fn();
    const onClose = jest.fn();

    renderModal({ onBriefReady, onClose });

    // info 无本窗 end 发起：内嵌 Brief 卡视图，不回调不关窗
    await waitFor(() => {
      expect(screen.getByText('设计简报 Design Brief')).toBeInTheDocument();
    });
    expect(onBriefReady).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
  });

  it('X 关闭（活跃态 open→false）→ client.cancel 取消讨论；brief-ready 迟到不弹卡仅静默清理', async () => {
    shellInvoke.mockResolvedValue({ discussionVoice: { guideSeen: true } });
    const onBriefReady = jest.fn();
    const onClose = jest.fn();
    const end = jest.fn().mockResolvedValue(undefined);
    const cancel = jest.fn();
    const close = jest.fn();

    // info 第一轮：活跃讨论态（listening）
    useDiscussionClientMock.mockImplementation(() => makeClient({ phase: 'listening', end, cancel, close }));
    const { rerenderOpen } = renderModal({ onBriefReady, onClose });

    // info X 关闭（open true→false）：取消语义走 cancel 中止会话（不收敛不落盘），本地 close 清理
    rerenderOpen(false);
    await waitFor(() => {
      expect(cancel).toHaveBeenCalledTimes(1);
    });
    expect(close).toHaveBeenCalledTimes(1);
    expect(end).not.toHaveBeenCalled();

    // info 收敛竞态兜底：brief-ready 到达（suppress 标记在位）→ 静音路径不回调 onBriefReady、不关窗
    useDiscussionClientMock.mockImplementation(() =>
      makeClient({ phase: 'brief-ready', brief: makeBrief(), end, cancel, close }),
    );
    rerenderOpen(false);
    expect(onBriefReady).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
    expect(cancel).toHaveBeenCalledTimes(1);
  });

  it('X 关闭（finalizing/agent-speaking 态）→ 同样走 client.cancel + client.close', async () => {
    shellInvoke.mockResolvedValue({ discussionVoice: { guideSeen: true } });
    for (const phase of ['finalizing', 'agent-speaking'] as const) {
      const end = jest.fn().mockResolvedValue(undefined);
      const cancel = jest.fn();
      const close = jest.fn();
      useDiscussionClientMock.mockImplementation(() => makeClient({ phase, end, cancel, close }));

      const { rerenderOpen } = renderModal({});
      rerenderOpen(false);
      await waitFor(() => {
        expect(cancel).toHaveBeenCalledTimes(1);
      });
      expect(close).toHaveBeenCalledTimes(1);
      expect(end).not.toHaveBeenCalled();
    }
  });

  it('X 关闭（idle/brief-ready 态）→ client.close 清理且不触发 end', async () => {
    shellInvoke.mockResolvedValue({ discussionVoice: { guideSeen: true } });
    const end = jest.fn().mockResolvedValue(undefined);
    const close = jest.fn();
    useDiscussionClientMock.mockImplementation(() => makeClient({ phase: 'idle', end, close }));

    const { rerenderOpen } = renderModal({});
    rerenderOpen(false);
    await waitFor(() => {
      expect(close).toHaveBeenCalledTimes(1);
    });
    expect(end).not.toHaveBeenCalled();
  });

  it('X 关闭取消后重开：suppress 标记复位，新一轮 brief-ready 切内嵌 Brief 卡（I3 恢复路径）', async () => {
    shellInvoke.mockResolvedValue({ discussionVoice: { guideSeen: true } });
    const onBriefReady = jest.fn();
    const onClose = jest.fn();
    const end = jest.fn().mockResolvedValue(undefined);
    const cancel = jest.fn();
    const close = jest.fn();

    // info 活跃态 X 关闭 → 取消讨论（cancel 中止会话），静音标记置位兜底迟到 brief-ready 不弹卡
    useDiscussionClientMock.mockImplementation(() => makeClient({ phase: 'listening', end, cancel, close }));
    const { rerenderOpen } = renderModal({ onBriefReady, onClose });
    rerenderOpen(false);
    await waitFor(() => {
      expect(cancel).toHaveBeenCalledTimes(1);
    });

    // info 重开沿：静音标记与取消流程标记清除
    rerenderOpen(true);

    // info 新一轮 brief-ready（重开后 resume 命中）：切内嵌 Brief 卡视图，不回调父级不关窗
    useDiscussionClientMock.mockImplementation(() =>
      makeClient({ phase: 'brief-ready', brief: makeBrief(), end, cancel, close }),
    );
    rerenderOpen(true);
    await waitFor(() => {
      expect(screen.getByText('设计简报 Design Brief')).toBeInTheDocument();
    });
    expect(onBriefReady).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
  });

  it('第二轮流程：initialResume=true 开→关→再开，第二次仍调 client.resume', async () => {
    shellInvoke.mockResolvedValue({ discussionVoice: { guideSeen: false } });
    const resume = jest.fn().mockResolvedValue(true);
    useDiscussionClientMock.mockImplementation(() => makeClient({ resume }));

    const { rerenderOpen } = renderModal({ initialResume: true });
    await waitFor(() => {
      expect(resume).toHaveBeenCalledTimes(1);
    });

    // info 关窗 → 再开（initialResume 保持 true）
    rerenderOpen(false);
    rerenderOpen(true);

    // info initialResumeDoneRef 已复位 → 第二次 resume 触发
    await waitFor(() => {
      expect(resume).toHaveBeenCalledTimes(2);
    });
  });

  it('client.error → 顶部红字条显示', async () => {
    shellInvoke.mockResolvedValue({ discussionVoice: { guideSeen: true } });
    useDiscussionClientMock.mockReturnValue(makeClient({ error: '未授权麦克风，请在系统设置中允许访问' }));

    renderModal();

    const bar = await screen.findByText('未授权麦克风，请在系统设置中允许访问');
    expect(bar.className).toContain('ref-vc-error');
  });

  it('initialResume=true → 跳过引导页直接 resume；resume 失败回退引导页', async () => {
    shellInvoke.mockResolvedValue({ discussionVoice: { guideSeen: false } });
    const client = makeClient({ resume: jest.fn().mockResolvedValue(true) });
    useDiscussionClientMock.mockReturnValue(client);

    renderModal({ initialResume: true });

    // info 直达讨论窗：resume 被调用且引导页不出现
    await waitFor(() => {
      expect(client.resume).toHaveBeenCalledTimes(1);
    });
    expect(screen.queryByText('开始讨论')).not.toBeInTheDocument();

    // info resume 失败（无活跃会话）→ 回退引导页兜底
    (client.resume as jest.Mock).mockResolvedValue(false);
    const fallback = render(
      <I18nProvider>
        <VoiceDiscussionModal open onClose={jest.fn()} initialResume />
      </I18nProvider>,
    );
    expect(await screen.findByText('开始讨论')).toBeInTheDocument();
    fallback.unmount();
  });

  it('I3 resume 命中 brief-ready 会话：模态内嵌 Brief 卡，不回调 onBriefReady 不关窗', async () => {
    shellInvoke.mockResolvedValue({ discussionVoice: { guideSeen: false } });
    const brief = makeBrief();
    // info resume 后渲染态推进为 brief-ready（模拟服务端快照回放）
    const client = makeClient({ resume: jest.fn().mockResolvedValue(true), phase: 'listening', brief: null });
    useDiscussionClientMock.mockImplementationOnce(() => client);
    useDiscussionClientMock.mockImplementation(() => makeClient({ resume: jest.fn().mockResolvedValue(true), phase: 'brief-ready', brief }));

    const onBriefReady = jest.fn();
    const onClose = jest.fn();
    renderModal({ initialResume: true, onBriefReady, onClose });

    // info 内嵌 Brief 卡可见（标题来自 Brief 卡），不回调父级不关窗
    await waitFor(() => {
      expect(screen.getByText('设计简报 Design Brief')).toBeInTheDocument();
    });
    expect(onBriefReady).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
    // info 注入与继续讨论按钮可见（无 onSendText 时注入按钮不渲染）
    expect(screen.queryByRole('button', { name: /确认注入/ })).not.toBeInTheDocument();
    expect(screen.getByText('继续讨论')).toBeInTheDocument();
  });

  it('I3 内嵌 Brief 卡「继续讨论」→ client.resume(sessionId) 回讨论窗', async () => {
    shellInvoke.mockResolvedValue({ discussionVoice: { guideSeen: false } });
    const brief = makeBrief();
    const resume = jest.fn().mockResolvedValue(true);
    useDiscussionClientMock.mockImplementation(() =>
      makeClient({ resume, phase: 'brief-ready', brief, snapshot: makeSnapshot({ sessionId: 'disc-brief' }) }),
    );

    const { rerenderOpen } = renderModal({ initialResume: true });
    await screen.findByText('继续讨论');

    // info 点继续讨论：定向 resume 该会话（视图切换由后续渲染态驱动）
    fireEvent.click(screen.getByText('继续讨论'));
    await waitFor(() => {
      expect(resume).toHaveBeenCalledWith('disc-brief');
    });
    rerenderOpen(false);
    rerenderOpen(true);
  });

  it('I3 内嵌 Brief 卡确认注入 → onSendText 被调（注入入口透传）', async () => {
    shellInvoke.mockResolvedValue({ discussionVoice: { guideSeen: false } });
    const brief = makeBrief();
    useDiscussionClientMock.mockImplementation(() =>
      makeClient({ resume: jest.fn().mockResolvedValue(true), phase: 'brief-ready', brief }),
    );
    const onSendText = jest.fn().mockResolvedValue(undefined);

    renderModal({ initialResume: true, onSendText });
    const injectBtn = await screen.findByRole('button', { name: /确认注入/ });

    fireEvent.click(injectBtn);
    await waitFor(() => {
      expect(onSendText).toHaveBeenCalledWith(`[Design Brief]\n\n${brief.markdown}`);
    });
  });

  it('附件上传防重：sendAttachment 挂起期间附件按钮 loading，第二次选择被拦截', async () => {
    shellInvoke.mockResolvedValue({ discussionVoice: { guideSeen: true } });
    // info sendAttachment 挂起：模拟上行进行中
    let resolveAttach!: () => void;
    const pendingAttach = new Promise<void>((resolve) => {
      resolveAttach = resolve;
    });
    useDiscussionClientMock.mockReturnValue(
      makeClient({ sendAttachment: jest.fn().mockReturnValue(pendingAttach) }),
    );

    renderModal();
    await screen.findByText('结束');

    // info 第一次选择文件：进入上行中（每次断言用当前 DOM 引用，loading 重渲染会替换按钮节点）
    const getAttachBtn = (): HTMLButtonElement => screen.getByTitle('附件') as HTMLButtonElement;
    const getFileInput = (): Element =>
      screen.getByTitle('附件').closest('span')?.querySelector('input[type="file"]') as Element;
    const client = useDiscussionClientMock.mock.results[0]?.value as DiscussionClientApi;
    fireEvent.change(getFileInput(), {
      target: { files: [new File(['内容'], 'a.md', { type: 'text/markdown' })] },
    });
    // info 读文本（FileReader）+ sendAttachment 全链路完成才继续
    await waitFor(() => {
      expect(client.sendAttachment).toHaveBeenCalledTimes(1);
    });
    expect(getAttachBtn().className).toContain('is-loading');
    expect(getAttachBtn()).toBeDisabled();

    // info 上行中第二次选择：handleFile 守卫拦截，sendAttachment 不二次触发
    fireEvent.change(getFileInput(), {
      target: { files: [new File(['内容2'], 'b.md', { type: 'text/markdown' })] },
    });
    expect(client.sendAttachment).toHaveBeenCalledTimes(1);

    // info 上行完成后按钮恢复（loading 解除、可再次选择）
    resolveAttach();
    await waitFor(() => {
      expect(getAttachBtn().className).not.toContain('is-loading');
    });
    expect(getAttachBtn()).not.toBeDisabled();
  });
});
