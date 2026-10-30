import {
  INTERACTION_GATE_EVENT_TYPES,
  isInteractionGateEvent,
  shouldNotifyForWindow,
  createNotificationDeduper,
} from '../notificationGateCore';

/** isInteractionGateEvent：五类交互门事件识别 */
describe('isInteractionGateEvent', () => {
  it('五类门事件均命中', () => {
    expect(isInteractionGateEvent('tool_approval_request')).toBe(true);
    expect(isInteractionGateEvent('cfg_approval_request')).toBe(true);
    expect(isInteractionGateEvent('user_input_request')).toBe(true);
    expect(isInteractionGateEvent('plan_question_request')).toBe(true);
    expect(isInteractionGateEvent('agent_mistake_limit')).toBe(true);
  });

  it('首 chunk 门（自动恢复型）不通知', () => {
    expect(isInteractionGateEvent('agent_first_chunk_gate')).toBe(false);
  });

  it('普通流式/同步事件不通知', () => {
    expect(isInteractionGateEvent('chat_stream_delta')).toBe(false);
    expect(isInteractionGateEvent('agent_session_sync')).toBe(false);
    expect(isInteractionGateEvent('thread_title_updated')).toBe(false);
    expect(isInteractionGateEvent('')).toBe(false);
  });

  it('五类门集合与判定函数一致', () => {
    expect(INTERACTION_GATE_EVENT_TYPES.size).toBe(5);
    for (const type of INTERACTION_GATE_EVENT_TYPES) {
      expect(isInteractionGateEvent(type)).toBe(true);
    }
  });
});

/** shouldNotifyForWindow：仅失焦或最小化时通知 */
describe('shouldNotifyForWindow', () => {
  it('聚焦且未最小化：不通知', () => {
    expect(shouldNotifyForWindow({ isFocused: true, isMinimized: false })).toBe(false);
  });

  it('失焦且未最小化：通知', () => {
    expect(shouldNotifyForWindow({ isFocused: false, isMinimized: false })).toBe(true);
  });

  it('最小化（无论聚焦）：通知', () => {
    expect(shouldNotifyForWindow({ isFocused: true, isMinimized: true })).toBe(true);
    expect(shouldNotifyForWindow({ isFocused: false, isMinimized: true })).toBe(true);
  });
});

/** createNotificationDeduper：同线程同门类型窗口期去重 */
describe('createNotificationDeduper', () => {
  it('窗口期内同线程同类型仅首次允许通知', () => {
    let now = 1_000;
    const allow = createNotificationDeduper(10_000, () => now);
    expect(allow('t-1', 'tool_approval_request')).toBe(true);
    now = 5_000;
    expect(allow('t-1', 'tool_approval_request')).toBe(false);
  });

  it('窗口期外重新允许通知', () => {
    let now = 1_000;
    const allow = createNotificationDeduper(10_000, () => now);
    expect(allow('t-1', 'tool_approval_request')).toBe(true);
    now = 11_001;
    expect(allow('t-1', 'tool_approval_request')).toBe(true);
  });

  it('不同门类型互不去重', () => {
    const allow = createNotificationDeduper(10_000, () => 1_000);
    expect(allow('t-1', 'tool_approval_request')).toBe(true);
    expect(allow('t-1', 'user_input_request')).toBe(true);
  });

  it('不同线程互不去重', () => {
    const allow = createNotificationDeduper(10_000, () => 1_000);
    expect(allow('t-1', 'tool_approval_request')).toBe(true);
    expect(allow('t-2', 'tool_approval_request')).toBe(true);
  });

  it('抑制命中会顺延窗口（持续等待的门不重复轰炸）', () => {
    let now = 1_000;
    const allow = createNotificationDeduper(10_000, () => now);
    expect(allow('t-1', 'tool_approval_request')).toBe(true);
    now = 8_000;
    expect(allow('t-1', 'tool_approval_request')).toBe(false);
    // info 抑制期间再次触发：窗口应从最新触发时刻顺延
    now = 17_000;
    expect(allow('t-1', 'tool_approval_request')).toBe(false);
    now = 27_001;
    expect(allow('t-1', 'tool_approval_request')).toBe(true);
  });
});
