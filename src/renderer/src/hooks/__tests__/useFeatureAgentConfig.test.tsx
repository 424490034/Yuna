import { renderHook, act } from '@testing-library/react';
import { useFeatureAgentConfig } from '../useFeatureAgentConfig';

// Mock nodeServer 请求：useRequest 返回 [responseValues, trigger, cancel] 元组
jest.mock('../../hooks/useRequest', () => ({
  useRequest: jest.fn().mockReturnValue([
    { loading: false, data: undefined, error: undefined },
    jest.fn().mockResolvedValue({ success: true }),
    jest.fn(),
  ]),
}));

describe('useFeatureAgentConfig', () => {
  it('should return config with default values', () => {
    const { result } = renderHook(() => useFeatureAgentConfig('agent-1'));

    expect(result.current.config).toBeDefined();
    expect(result.current.config.permissionMode).toBe('default');
  });

  it('should update config when updateConfig is called', async () => {
    const { result } = renderHook(() => useFeatureAgentConfig('agent-1'));

    await act(async () => {
      await result.current.updateConfig({ permissionMode: 'auto' });
    });

    expect(result.current.config.permissionMode).toBe('auto');
  });
});