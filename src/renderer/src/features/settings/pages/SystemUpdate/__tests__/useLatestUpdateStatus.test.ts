import { act, renderHook } from '@testing-library/react';
import { useLatestUpdateStatus } from '../hooks/useLatestUpdateStatus';

describe('useLatestUpdateStatus', () => {
  it('丢弃请求开始后已有更新推送的旧响应', () => {
    const { result } = renderHook(() => useLatestUpdateStatus());
    const requestVersion = result.current.beginRequest();

    act(() => {
      result.current.applyPush({
        state: 'downloading',
        progress: {
          percent: 24,
          bytesPerSecond: 1024,
          total: 4096,
          transferred: 1024,
        },
      });
    });
    let applied = true;
    act(() => {
      applied = result.current.applyIfCurrent(
        { state: 'available', info: { version: '0.8.0' } },
        requestVersion,
      );
    });

    expect(applied).toBe(false);
    expect(result.current.status).toMatchObject({ state: 'downloading' });
  });

  it('无更新鲜状态时提交响应并递增版本', () => {
    const { result } = renderHook(() => useLatestUpdateStatus());
    const requestVersion = result.current.beginRequest();

    act(() => {
      expect(
        result.current.applyIfCurrent(
          { state: 'not-available', reason: 'unsupported' },
          requestVersion,
        ),
      ).toBe(true);
    });

    expect(result.current.status).toEqual({
      state: 'not-available',
      reason: 'unsupported',
    });
    expect(result.current.beginRequest()).toBe(requestVersion + 1);
  });
});
