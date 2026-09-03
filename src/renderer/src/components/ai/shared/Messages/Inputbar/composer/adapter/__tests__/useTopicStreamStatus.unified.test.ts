/**
 * @jest-environment jsdom
 */
// info useTopicStreamStatus 两源合并测试（edge → 统一流迁移）
// info 覆盖：统一流 sending store 源 / ACP compat 源不变 / isFulfilled+markSeen 语义保持

// info mock chat-compat（真实 zustand store，可 setState 控制 ACP sending）
jest.mock('../../../../../../../../features/openclaw/stores/chat-compat', () => {
  const { create } = jest.requireActual('zustand');
  return {
    useChatCompatStore: create(() => ({ sending: false })),
  };
});

import { act, renderHook } from '@testing-library/react';
import { useChatCompatStore } from '../../../../../../../../features/openclaw/stores/chat-compat';
import { useUnifiedStreamSendingStore } from '../../../../../stores/unifiedStreamSending';
import { useTopicStreamStatus } from '../useTopicStreamStatus';

describe('useTopicStreamStatus 两源合并（统一流 sending 源）', () => {
  beforeEach(() => {
    // info 重置两源状态
    useChatCompatStore.setState({ sending: false });
    useUnifiedStreamSendingStore.setState({ sendingByTopic: {} });
  });

  // 测试用例: 统一流源 — unified store 置位后 isPending=true
  it('unified store 置位时 isPending 为 true', () => {
    const { result } = renderHook(() => useTopicStreamStatus('edge:c1'));

    expect(result.current.isPending).toBe(false);

    act(() => {
      useUnifiedStreamSendingStore.getState().setSending('edge:c1', true);
    });

    expect(result.current.isPending).toBe(true);
  });

  // 测试用例: scopeKey 隔离 — 其他 topic 的 unified 状态不影响本 topic
  it('其他 topic 的 unified 状态不串扰', () => {
    const { result } = renderHook(() => useTopicStreamStatus('edge:c1'));

    act(() => {
      useUnifiedStreamSendingStore.getState().setSending('edge:c2', true);
    });

    expect(result.current.isPending).toBe(false);
  });

  // 测试用例: ACP 源语义不变 — compat store sending=true 时 isPending=true（OR 合并）
  it('ACP compat 源语义保持（OR 合并）', () => {
    const { result } = renderHook(() => useTopicStreamStatus('edge:c1'));

    act(() => {
      useChatCompatStore.setState({ sending: true });
    });

    expect(result.current.isPending).toBe(true);

    // info 两源独立：ACP 置位时 unified 未置位也命中
    act(() => {
      useUnifiedStreamSendingStore.getState().setSending('edge:c1', false);
    });

    expect(result.current.isPending).toBe(true);
  });

  // 测试用例: isFulfilled/markSeen 语义保持 — 两源均空闲 + markSeen 后 fulfilled
  it('isFulfilled 与 markSeen 语义保持', () => {
    const { result } = renderHook(() => useTopicStreamStatus('edge:c1'));

    // info 未 markSeen 前 fulfilled=false
    expect(result.current.isFulfilled).toBe(false);

    act(() => {
      result.current.markSeen();
    });

    expect(result.current.isFulfilled).toBe(true);

    // info 发送中时 fulfilled 回落 false
    act(() => {
      useUnifiedStreamSendingStore.getState().setSending('edge:c1', true);
    });

    expect(result.current.isFulfilled).toBe(false);
  });
});
