/**
 * ideVoice 请求配置测试：手动触发且不取消在途播报。
 */
import { NodeIPCServerUrl } from '../../../consts/request';

/** useRequest 替身 */
const mockUseRequest = jest.fn();

jest.mock('../../../hooks/useRequest', () => ({
  useRequest: (...args: unknown[]) => mockUseRequest(...args),
}));

import { useIdeVoiceSpeak } from '../ideVoice';

describe('useIdeVoiceSpeak', () => {
  beforeEach(() => {
    mockUseRequest.mockReset();
    mockUseRequest.mockReturnValue([{}, jest.fn(), jest.fn()]);
  });

  it('手动触发且不自动取消在途请求', () => {
    useIdeVoiceSpeak();

    expect(mockUseRequest).toHaveBeenCalledWith(
      {
        url: NodeIPCServerUrl.IdeVoiceSpeak,
        method: 'post',
      },
      {
        manual: true,
        autoCancel: false,
      },
    );
  });
});
