import { winNotification } from '../../../../ElectronNotification';
import {
  extractGatePayload,
  notifyInteractionGateIfNeeded,
  registerIdeChatNotifyClickHandler,
  resetIdeChatNotifyStateForTest,
} from '../ideChatNotifyCore';
import {
  getYunaWindowById,
  resolveYunaWindowHostId,
} from '../../../../routerWin/ide/yunaAppWindow';
import { parseAskForm } from '../../../../../../shared/ide/askForm/parse';

jest.mock('../../../../ElectronNotification', () => ({ winNotification: jest.fn() }));

jest.mock('../../../../routerWin/ide/yunaAppWindow', () => ({
  getYunaWindowById: jest.fn(() => null),
  resolveYunaWindowHostId: jest.fn(() => null),
}));

/** 构造窗口状态探针（显式声明聚焦/最小化状态） */
function createWindowProbe(options?: { isFocused?: boolean; isMinimized?: boolean }) {
  return {
    isFocused: jest.fn(() => options?.isFocused ?? false),
    isMinimized: jest.fn(() => options?.isMinimized ?? false),
  };
}

/** 读取最近一次 winNotification 调用参数 */
function lastNotifyCall(): { title: string; body: string; onClick?: () => void } {
  const calls = (winNotification as jest.Mock).mock.calls;
  return calls[calls.length - 1][0];
}

beforeEach(() => {
  resetIdeChatNotifyStateForTest();
  (winNotification as jest.Mock).mockClear();
  (getYunaWindowById as jest.Mock).mockClear();
  (resolveYunaWindowHostId as jest.Mock).mockClear();
});

/** extractGatePayload：交互门事件关键字段提取 */
describe('extractGatePayload', () => {
  it('非对象与 null 返回 null', () => {
    expect(extractGatePayload(null)).toBeNull();
    expect(extractGatePayload('tool_approval_request')).toBeNull();
    expect(extractGatePayload(42)).toBeNull();
  });

  it('非门类型事件返回 null', () => {
    expect(extractGatePayload({ type: 'chat_stream_delta', threadId: 't-1' })).toBeNull();
    expect(extractGatePayload({ threadId: 't-1' })).toBeNull();
    expect(
      extractGatePayload({ type: 'agent_first_chunk_gate', threadId: 't-1' }),
    ).toBeNull();
  });

  it('门事件但 threadId 非法返回 null', () => {
    expect(extractGatePayload({ type: 'tool_approval_request' })).toBeNull();
    expect(extractGatePayload({ type: 'tool_approval_request', threadId: 123 })).toBeNull();
  });

  it('五类门事件均提取 type/threadId/record', () => {
    const types = [
      'tool_approval_request',
      'cfg_approval_request',
      'user_input_request',
      'plan_question_request',
      'agent_mistake_limit',
    ];
    for (const type of types) {
      const payload = { type, threadId: 't-1', detail: 'x' };
      const gate = extractGatePayload(payload);
      expect(gate).not.toBeNull();
      expect(gate?.type).toBe(type);
      expect(gate?.threadId).toBe('t-1');
      expect(gate?.record).toBe(payload);
    }
  });
});

/** notifyInteractionGateIfNeeded：失焦判定 + 去重 + 通知发送 */
describe('notifyInteractionGateIfNeeded', () => {
  it('普通流式事件不通知', () => {
    notifyInteractionGateIfNeeded(
      'win-1',
      { type: 'chat_stream_delta', threadId: 't-1' },
      createWindowProbe({ isFocused: false, isMinimized: false }),
    );
    expect(winNotification).not.toHaveBeenCalled();
  });

  it('聚焦且未最小化时不通知', () => {
    notifyInteractionGateIfNeeded(
      'win-1',
      { type: 'tool_approval_request', threadId: 't-1' },
      createWindowProbe({ isFocused: true, isMinimized: false }),
    );
    expect(winNotification).not.toHaveBeenCalled();
  });

  it('失焦时通知并携带细节文案与点击回调', () => {
    notifyInteractionGateIfNeeded(
      'win-1',
      { type: 'tool_approval_request', threadId: 't-1', detail: 'bash 命令等待审批' },
      createWindowProbe({ isFocused: false, isMinimized: false }),
    );
    expect(winNotification).toHaveBeenCalledTimes(1);
    const call = lastNotifyCall();
    expect(call.title).toBe('AI 助手等待确认');
    expect(call.body).toBe('bash 命令等待审批');
    expect(typeof call.onClick).toBe('function');
  });

  it('最小化（即使聚焦）也通知', () => {
    notifyInteractionGateIfNeeded(
      'win-1',
      { type: 'user_input_request', threadId: 't-1' },
      createWindowProbe({ isFocused: true, isMinimized: true }),
    );
    expect(winNotification).toHaveBeenCalledTimes(1);
  });

  it('payload 无可读字段时使用类型兜底文案', () => {
    notifyInteractionGateIfNeeded(
      'win-1',
      { type: 'plan_question_request', threadId: 't-1' },
      createWindowProbe({ isFocused: false, isMinimized: false }),
    );
    expect(lastNotifyCall().body).toContain('计划');
  });

  it('user_input_request 从嵌套 questions 提取首问', () => {
    notifyInteractionGateIfNeeded(
      'win-1',
      {
        type: 'user_input_request',
        threadId: 't-1',
        request: {
          html: '<form><p>选择哪种方案？</p><label><input type="radio" name="plan" value="a"> A</label><label><input type="radio" name="plan" value="b"> B</label></form>',
          form: parseAskForm(
            '<form><p>选择哪种方案？</p><label><input type="radio" name="plan" value="a"> A</label><label><input type="radio" name="plan" value="b"> B</label></form>',
          ),
        },
      },
      createWindowProbe({ isFocused: false, isMinimized: false }),
    );
    expect(lastNotifyCall().body).toBe('选择哪种方案？');
  });

  it('窗口状态读取抛错（已销毁）时不崩溃且不通知', () => {
    const destroyed = {
      isFocused: () => {
        throw new Error('destroyed');
      },
      isMinimized: () => false,
    };
    expect(() =>
      notifyInteractionGateIfNeeded(
        'win-1',
        { type: 'tool_approval_request', threadId: 't-1' },
        destroyed,
      ),
    ).not.toThrow();
    expect(winNotification).not.toHaveBeenCalled();
  });

  it('同线程同门类型窗口期去重', () => {
    const win = createWindowProbe({ isFocused: false, isMinimized: false });
    const payload = { type: 'cfg_approval_request', threadId: 't-1' };
    notifyInteractionGateIfNeeded('win-1', payload, win);
    notifyInteractionGateIfNeeded('win-1', payload, win);
    expect(winNotification).toHaveBeenCalledTimes(1);
  });

  it('不同线程互不去重', () => {
    const win = createWindowProbe({ isFocused: false, isMinimized: false });
    notifyInteractionGateIfNeeded('win-1', { type: 'cfg_approval_request', threadId: 't-1' }, win);
    notifyInteractionGateIfNeeded('win-1', { type: 'cfg_approval_request', threadId: 't-2' }, win);
    expect(winNotification).toHaveBeenCalledTimes(2);
  });
});

/** 点击链路：聚焦窗口 + 注册回调定位会话 */
describe('通知点击链路', () => {
  it('点击触发注册回调并收到 yunaWinId/threadId', () => {
    notifyInteractionGateIfNeeded(
      'win-1',
      { type: 'agent_mistake_limit', threadId: 't-9' },
      createWindowProbe({ isFocused: false, isMinimized: false }),
    );
    const handler = jest.fn();
    registerIdeChatNotifyClickHandler(handler);
    lastNotifyCall().onClick?.();
    expect(handler).toHaveBeenCalledWith('win-1', 't-9');
  });

  it('点击聚焦发起窗口（最小化先还原）', () => {
    const fakeWin = {
      isDestroyed: () => false,
      isMinimized: () => true,
      restore: jest.fn(),
      show: jest.fn(),
      focus: jest.fn(),
    };
    (getYunaWindowById as jest.Mock).mockReturnValue(fakeWin);
    notifyInteractionGateIfNeeded(
      'win-1',
      { type: 'tool_approval_request', threadId: 't-1' },
      createWindowProbe({ isFocused: false, isMinimized: false }),
    );
    lastNotifyCall().onClick?.();
    expect(fakeWin.restore).toHaveBeenCalledTimes(1);
    expect(fakeWin.show).toHaveBeenCalledTimes(1);
    expect(fakeWin.focus).toHaveBeenCalledTimes(1);
  });

  it('发起窗口不存在时回退宿主窗口聚焦', () => {
    const hostWin = {
      isDestroyed: () => false,
      isMinimized: () => false,
      restore: jest.fn(),
      show: jest.fn(),
      focus: jest.fn(),
    };
    (getYunaWindowById as jest.Mock).mockImplementation(
      (id: string) => (id === 'host-1' ? hostWin : null),
    );
    (resolveYunaWindowHostId as jest.Mock).mockReturnValue('host-1');
    notifyInteractionGateIfNeeded(
      'win-1',
      { type: 'tool_approval_request', threadId: 't-1' },
      createWindowProbe({ isFocused: false, isMinimized: false }),
    );
    lastNotifyCall().onClick?.();
    expect(hostWin.focus).toHaveBeenCalledTimes(1);
  });

  it('未注册回调时点击不崩溃', () => {
    notifyInteractionGateIfNeeded(
      'win-1',
      { type: 'tool_approval_request', threadId: 't-1' },
      createWindowProbe({ isFocused: false, isMinimized: false }),
    );
    expect(() => lastNotifyCall().onClick?.()).not.toThrow();
  });

  it('注册回调抛错时点击不崩溃', () => {
    notifyInteractionGateIfNeeded(
      'win-1',
      { type: 'tool_approval_request', threadId: 't-1' },
      createWindowProbe({ isFocused: false, isMinimized: false }),
    );
    registerIdeChatNotifyClickHandler(() => {
      throw new Error('boom');
    });
    expect(() => lastNotifyCall().onClick?.()).not.toThrow();
  });
});
