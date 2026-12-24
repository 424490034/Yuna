/**
 * useBotChannelStatus.test — 状态拉取 hook 测试
 * 覆盖：形状归一（缺项 unknown/兜底）/ refresh 可重入 / items 变更重拉
 */
import { renderHook, act, waitFor } from '@testing-library/react';

import { useBotChannelStatus } from '../../../../../../agent-chat/src/hooks/useBotChannelStatus';

type InvokeMock = jest.Mock;

/** 构造 shell mock */
function makeShell(invoke: InvokeMock): NonNullable<Window['yunaShell']> {
  return { invoke } as unknown as NonNullable<Window['yunaShell']>;
}

const ITEMS = [
  { id: 'bot-1', platform: 'telegram' },
  { id: 'bot-2', platform: 'slack' },
];

describe('useBotChannelStatus', () => {
  it('响应归一：缺项补 unknown，命中项透传状态', async () => {
    const invoke = jest.fn().mockResolvedValue({
      ok: true,
      statuses: [{ id: 'bot-1', state: 'running', errorSummary: 'x' }],
    });
    // info shell 引用需渲染间稳定（hook useEffect 依赖比较），避免无限重拉
    const shell = makeShell(invoke);
    const { result } = renderHook(() => useBotChannelStatus(shell, ITEMS));
    await waitFor(() => expect(result.current.statuses['bot-1']).toBeDefined());
    expect(result.current.statuses['bot-1']).toEqual({ state: 'running', errorSummary: 'x' });
    expect(result.current.statuses['bot-2']).toEqual({ state: 'unknown' });
  });

  it('拉取失败静默降级为全部 unknown', async () => {
    const invoke = jest.fn().mockRejectedValue(new Error('rpc down'));
    const shell = makeShell(invoke);
    const { result } = renderHook(() => useBotChannelStatus(shell, ITEMS));
    await waitFor(() => expect(result.current.statuses['bot-1']).toBeDefined());
    expect(result.current.statuses['bot-1']?.state).toBe('unknown');
    expect(result.current.statuses['bot-2']?.state).toBe('unknown');
  });

  it('refresh 可重入：递增触发重拉', async () => {
    const invoke = jest.fn().mockResolvedValue({ ok: true, statuses: [] });
    const shell = makeShell(invoke);
    const { result } = renderHook(() => useBotChannelStatus(shell, ITEMS));
    await waitFor(() => expect(invoke).toHaveBeenCalledTimes(1));
    act(() => {
      result.current.refresh();
    });
    await waitFor(() => expect(invoke).toHaveBeenCalledTimes(2));
  });

  it('shell 缺省时状态为空', () => {
    const { result } = renderHook(() => useBotChannelStatus(undefined, ITEMS));
    expect(result.current.statuses).toEqual({});
  });

  it('items 为空时不发起请求', () => {
    const invoke = jest.fn();
    renderHook(() => useBotChannelStatus(makeShell(invoke), []));
    expect(invoke).not.toHaveBeenCalled();
  });
});
