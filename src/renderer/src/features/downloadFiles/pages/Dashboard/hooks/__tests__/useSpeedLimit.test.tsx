import { act, renderHook, waitFor } from '@testing-library/react';
import type { SpeedLimitState } from '../../../../../../apis/aria2/speedLimit';
import { useSpeedLimit } from '../useSpeedLimit';

/** 刷新状态 */
const mockRefetch = jest.fn().mockResolvedValue(undefined);
/** 设置低速模式 */
const mockSetTurtle = jest.fn().mockResolvedValue(undefined);
/** 错误提示 */
const mockMessageError = jest.fn();

/** 限速状态夹具 */
const mockState: SpeedLimitState = {
  turtle: 'off',
  effective: { download: 0, upload: 0 },
  activeReason: 'none',
  scheduleActive: false,
  settings: {
    base: { download: 0, upload: 0 },
    alt: { download: 0, upload: 0 },
    turtle: 'off',
    auto: {
      schedule: { enabled: false, from: '', to: '', days: [] },
      videoApp: { enabled: false, processNames: [] },
      adaptive: {
        enabled: false,
        linkDown: 0,
        linkUp: 0,
        headroomPercent: 0,
        speedTest: {
          providers: [],
          selectedProviderId: '',
          concurrency: 0,
          maxDurationSec: 0,
          maxDataMB: 0,
        },
      },
    },
  },
  updatedAt: 0,
};

jest.mock('../../../../../../apis/aria2/speedLimit', () => ({
  useGetSpeedLimitState: () => [
    { data: mockState, loading: false, error: null },
    mockRefetch,
  ],
  useSetSpeedLimitTurtle: () => [null, mockSetTurtle],
}));

jest.mock('../../../../../../hooks/useMessage', () => ({
  useMessage: () => ({
    success: jest.fn(),
    error: mockMessageError,
    info: jest.fn(),
    warning: jest.fn(),
    loading: jest.fn(),
    open: jest.fn(),
    confirm: jest.fn(),
  }),
}));

describe('useSpeedLimit', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockRefetch.mockResolvedValue(undefined);
    mockSetTurtle.mockResolvedValue(undefined);
  });

  it('切换档位调用真实接口并刷新状态', async () => {
    const { result } = renderHook(() => useSpeedLimit());
    await act(async () => {
      await result.current.setMode('auto');
    });
    expect(mockSetTurtle).toHaveBeenCalledWith({ data: { turtle: 'auto' } });
    expect(mockRefetch).toHaveBeenCalled();
  });

  it('切换失败时记录错误状态并提示', async () => {
    mockSetTurtle.mockRejectedValueOnce(new Error('turtle-failed'));
    const { result } = renderHook(() => useSpeedLimit());
    await act(async () => {
      await result.current.setMode('on');
    });
    await waitFor(() => expect(result.current.error).toBe('turtle-failed'));
    expect(mockMessageError).toHaveBeenCalledWith('turtle-failed');
  });
});
