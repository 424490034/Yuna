// info 渠道日志仍走宿主 ChannelsLogs 路由
import { render, waitFor } from '@testing-library/react';
import { NodeIPCServerUrl } from '../../../../../../consts/request';

// info 捕获宿主日志请求（稳定响应对象避免 effect 循环）
const mockLogFetcher = jest.fn();
const mockLogState = { data: { success: true, logs: [] }, loading: false };
jest.mock('../../../../../../hooks/useRequest', () => ({
  useRequest: jest.fn(() => [mockLogState, mockLogFetcher]),
}));

import { useRequest } from '../../../../../../hooks/useRequest';
import { ChannelLogModal } from '../ChannelLogModal';

describe('ChannelLogModal', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockLogFetcher.mockResolvedValue({ data: { success: true, logs: [] } });
  });

  it('打开时请求宿主渠道日志接口', async () => {
    render(
      <ChannelLogModal
        open
        channelType="telegram"
        accountId="bot-1"
        onClose={jest.fn()}
      />,
    );

    const config = (useRequest as jest.Mock).mock.calls[0][0] as { url: string };
    expect(config.url).toBe(NodeIPCServerUrl.ChannelsLogs);
    await waitFor(() =>
      expect(mockLogFetcher).toHaveBeenCalledWith({
        data: { channelType: 'telegram', accountId: 'bot-1' },
      }),
    );
  });
});
