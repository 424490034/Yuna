/**
 * @jest-environment jsdom
 */
// info useFollowupQueue steerNow 单元测试（steer 直发：不等流完成手动发送指定队列项）

// info mock Storage（隔离 localStorage 依赖）
jest.mock('../../../../../../../utils/storage', () => ({
  Storage: {
    get: jest.fn(() => null),
    set: jest.fn(),
    remove: jest.fn(),
  },
}));

import { act, renderHook } from '@testing-library/react';
import { useFollowupQueue } from '../useFollowupQueue';
import type { ComposerQueuedMessagePayload } from '../useFollowupQueue';
import type { ComposerSerializedDraft } from '../types';

// info jsdom 未实现 crypto.randomUUID，测试内 polyfill
if (typeof globalThis.crypto.randomUUID !== 'function') {
  Object.defineProperty(globalThis.crypto, 'randomUUID', {
    value: () => 'test-uuid-' + Math.random().toString(36).slice(2),
    configurable: true,
  });
}

// info 构造序列化草稿
function makeDraft(text: string): ComposerSerializedDraft {
  return { text, tokens: [] } as unknown as ComposerSerializedDraft;
}

// info 构造发送 payload
function makePayload(text: string): ComposerQueuedMessagePayload {
  return { text };
}

describe('useFollowupQueue steerNow（steer 直发）', () => {
  // info 建立 hook 并入队两条消息
  function setup(onDrain: jest.Mock, onDrainFailed?: jest.Mock) {
    const { result } = renderHook(() =>
      useFollowupQueue({
        scopeKey: 'scope-steer',
        isFulfilled: false,
        markSeen: jest.fn(),
        onDrain,
        onDrainFailed,
      }),
    );
    act(() => {
      result.current.enqueue(makeDraft('第一条'), makePayload('第一条'));
      result.current.enqueue(makeDraft('第二条'), makePayload('第二条'));
    });
    return result;
  }

  // 测试用例: steerNow 调用 onDrain 发送指定项 payload，成功后该项出队
  it('发送指定项并在成功后出队', async () => {
    const onDrain = jest.fn().mockResolvedValue(true);
    const result = setup(onDrain);

    const targetId = result.current.items[0].id;
    let sent = false;
    await act(async () => {
      sent = await result.current.steerNow(targetId);
    });

    expect(sent).toBe(true);
    // info onDrain 收到目标项 payload（而非队首之外的内容）
    expect(onDrain).toHaveBeenCalledWith(makePayload('第一条'));
    // info 目标项出队，剩余队列为第二条
    expect(result.current.items.map((item) => item.payload.text)).toEqual([
      '第二条',
    ]);
  });

  // 测试用例: 发送失败保留队列项并触发 onDrainFailed
  it('发送失败时保留并触发 onDrainFailed', async () => {
    const onDrain = jest.fn().mockResolvedValue(false);
    const onDrainFailed = jest.fn();
    const result = setup(onDrain, onDrainFailed);

    const targetId = result.current.items[1].id;
    let sent = true;
    await act(async () => {
      sent = await result.current.steerNow(targetId);
    });

    expect(sent).toBe(false);
    expect(onDrainFailed).toHaveBeenCalledTimes(1);
    // info 失败不出队
    expect(result.current.items).toHaveLength(2);
  });

  // 测试用例: 无该 id 时返回 false 且不触发发送
  it('无该 id 时返回 false', async () => {
    const onDrain = jest.fn().mockResolvedValue(true);
    const result = setup(onDrain);

    let sent = true;
    await act(async () => {
      sent = await result.current.steerNow('not-exist-id');
    });

    expect(sent).toBe(false);
    expect(onDrain).not.toHaveBeenCalled();
    expect(result.current.items).toHaveLength(2);
  });

  // 测试用例: 队列为空时返回 false
  it('队列为空时返回 false', async () => {
    const onDrain = jest.fn().mockResolvedValue(true);
    const { result } = renderHook(() =>
      useFollowupQueue({
        scopeKey: 'scope-empty',
        isFulfilled: false,
        markSeen: jest.fn(),
        onDrain,
      }),
    );

    let sent = true;
    await act(async () => {
      sent = await result.current.steerNow('any-id');
    });

    expect(sent).toBe(false);
    expect(onDrain).not.toHaveBeenCalled();
  });
});
