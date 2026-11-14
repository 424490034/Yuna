import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { SpeedLimitSettingsPanel } from '../components/SpeedLimitSettingsPanel';

/** 设置保存 mock */
const mockSetProfile = jest.fn().mockResolvedValue({ data: {} });
/** 低速模式 mock */
const mockSetTurtle = jest.fn().mockResolvedValue({ data: {} });
/** 峰值估算 mock */
const mockEstimate = jest.fn().mockResolvedValue({ data: { ok: false } });
/** 测速 mock */
const mockRunTest = jest.fn().mockResolvedValue({ data: { ok: false } });
/** 刷新 mock */
const mockRefetch = jest.fn().mockResolvedValue(undefined);

jest.mock('../../../../../apis/aria2/speedLimit', () => ({
  useGetSpeedLimitState: () => [
    {
      data: {
        turtle: 'off',
        effective: { download: 100, upload: 10 },
        activeReason: 'base',
        scheduleActive: false,
        updatedAt: 0,
        settings: {
          base: { download: 100, upload: 10 },
          alt: { download: 50, upload: 5 },
          turtle: 'off',
          auto: {
            schedule: {
              enabled: false,
              from: '23:00',
              to: '07:00',
              days: [],
            },
            videoApp: { enabled: false, processNames: [] },
            adaptive: {
              enabled: false,
              linkDown: 0,
              linkUp: 0,
              headroomPercent: 80,
              speedTest: {
                providers: [],
                selectedProviderId: '',
                concurrency: 4,
                maxDurationSec: 10,
                maxDataMB: 1024,
              },
            },
          },
        },
      },
      loading: false,
    },
    mockRefetch,
  ],
  useSetSpeedLimitProfile: () => [{}, mockSetProfile],
  useSetSpeedLimitTurtle: () => [{}, mockSetTurtle],
  useEstimateSpeedLimitFromPeak: () => [{}, mockEstimate],
  useRunSpeedLimitTest: () => [{ loading: false }, mockRunTest],
}));

jest.mock('../../../../../hooks/useMessage', () => ({
  useMessage: () => ({
    success: jest.fn(),
    error: jest.fn(),
    info: jest.fn(),
  }),
}));

describe('SpeedLimitSettingsPanel', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('展示双档限速并保存修改', async () => {
    render(<SpeedLimitSettingsPanel />);
    expect(await screen.findByText('双档限速')).toBeInTheDocument();
    const input = screen.getByLabelText('常规下载限速');
    fireEvent.change(input, { target: { value: '2048' } });
    fireEvent.click(screen.getByRole('button', { name: '保存限速设置' }));
    await waitFor(() => {
      expect(mockSetProfile).toHaveBeenCalledWith({
        data: {
          patch: expect.objectContaining({
            base: { download: 2048, upload: 10 },
          }),
        },
      });
    });
  });

  it('未配置 provider 时禁用测速并提示不伪造数据', async () => {
    render(<SpeedLimitSettingsPanel />);
    expect(
      await screen.findByText(/当前没有配置测速提供方/),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '运行测速' })).toBeDisabled();
  });
});
