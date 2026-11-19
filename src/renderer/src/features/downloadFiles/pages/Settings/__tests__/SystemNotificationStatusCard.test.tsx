import React from 'react';
import { render, screen } from '@testing-library/react';
import { SystemNotificationStatusCard } from '../components/SystemNotificationStatusCard';
import type { SystemNotificationStatusResponse } from '../../../../../../../main/utils/nodeServer/server/aria2/notification/systemStatus';

/** 重新查询桩 */
const mockRefetch = jest.fn().mockResolvedValue(undefined);

/** 状态响应桩 */
let mockStatusResult: {
  data?: SystemNotificationStatusResponse;
  loading: boolean;
  error?: Error;
} = {
  data: undefined,
  loading: false,
};

jest.mock('../../../../../apis/aria2/downloader', () => ({
  useGetSystemNotificationStatus: () => [mockStatusResult, mockRefetch],
}));

/** 构造状态响应 */
const makeStatus = (
  overrides: Partial<SystemNotificationStatusResponse> = {},
): SystemNotificationStatusResponse => ({
  capability: {
    supported: true,
    platform: 'darwin',
    authorization: 'authorized',
    authorizationSource: 'macos-settings',
    checkedAt: 1000,
  },
  degraded: false,
  degradationReason: null,
  quietHours: { enabled: true, start: '23:00', end: '07:00' },
  quietActive: true,
  lastFailure: null,
  lastSuppressed: {
    outcome: 'suppressed',
    reasonCode: 'quiet-hours',
    reason: '静默时段内跳过系统弹窗',
    at: 1000,
  },
  lastDelivered: null,
  checkedAt: 1000,
  ...overrides,
});

describe('SystemNotificationStatusCard', () => {
  beforeEach(() => {
    mockRefetch.mockClear();
  });

  it('展示支持状态与授权状态', () => {
    mockStatusResult = { data: makeStatus(), loading: false };
    render(<SystemNotificationStatusCard />);
    expect(screen.getByText('系统通知状态')).toBeInTheDocument();
    expect(screen.getByText('支持')).toBeInTheDocument();
    expect(screen.getByText('已授权')).toBeInTheDocument();
    expect(screen.getByText(/静默时段内跳过/)).toBeInTheDocument();
  });

  it('不支持通知时展示不支持与未知授权', () => {
    mockStatusResult = {
      data: makeStatus({
        capability: {
          supported: false,
          platform: 'linux',
          authorization: 'unsupported',
          authorizationSource: 'unsupported',
          checkedAt: 1000,
        },
      }),
      loading: false,
    };
    render(<SystemNotificationStatusCard />);
    expect(screen.getAllByText('不支持')).toHaveLength(2);
    expect(screen.getByText('支持状态')).toBeInTheDocument();
    expect(screen.getByText('授权状态')).toBeInTheDocument();
  });

  it('状态查询失败时明确降级且重试按钮可用', () => {
    mockStatusResult = { data: undefined, loading: false, error: new Error('x') };
    render(<SystemNotificationStatusCard />);
    expect(
      screen.getByText('状态查询失败，通知主流程不受影响'),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '重新检查' })).not.toBeDisabled();
  });
});
