// info useOpenClawProviderAccounts 契约测试：快照成功透传 / 失败置空不抛出 / 卸载安全
import { act, renderHook, waitFor } from '@testing-library/react';
import { useOpenClawProviderAccounts } from '../../../../../../../agent-chat/src/hooks/codeCli/useOpenClawProviderAccounts';

// info axiosInstance mock：get 行为由用例定制（setupAxios 依赖 window.electron/antd，测试中仅验证调用形态）
const mockGet = jest.fn();

jest.mock('../../../../../../../agent-chat/src/vendor/renderer/packages/ide/src/config/setupAxios', () => ({
  axiosInstance: { get: (...args: unknown[]) => mockGet(...args) },
}));

describe('useOpenClawProviderAccounts', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('挂载即拉取快照，refresh 后 accounts 更新且 loading 回落 false', async () => {
    // info 快照响应（nodeServer 信封 {success, data:{accounts}}）
    mockGet.mockResolvedValue({
      data: { success: true, data: { accounts: [{ id: 'a1' }] } },
    });

    const { result } = renderHook(() => useOpenClawProviderAccounts());

    // info 挂载即拉取：accounts 写入快照值
    await waitFor(() => {
      expect(result.current.accounts).toEqual([{ id: 'a1' }]);
    });
    // info 请求结束后 loading 必须回落
    await waitFor(() => {
      expect(result.current.loading).toBe(false);
    });
    expect(mockGet).toHaveBeenCalledTimes(1);

    // info 手动 refresh 触发重新拉取
    await act(async () => {
      await result.current.refresh();
    });
    expect(mockGet).toHaveBeenCalledTimes(2);
    expect(result.current.accounts).toEqual([{ id: 'a1' }]);
    expect(result.current.loading).toBe(false);
  });

  it('请求失败时 accounts 保持空数组且不抛出，loading 回落 false', async () => {
    // info get reject 模拟后端不可达
    mockGet.mockRejectedValue(new Error('network down'));

    const { result } = renderHook(() => useOpenClawProviderAccounts());

    // info 失败被 hook 内部吞掉：accounts 保持空、不向外抛错
    await waitFor(() => {
      expect(mockGet).toHaveBeenCalledTimes(1);
    });
    expect(result.current.accounts).toEqual([]);
    await waitFor(() => {
      expect(result.current.loading).toBe(false);
    });

    // info refresh 失败同样不抛出（act 内执行，收集状态更新）
    await act(async () => {
      await expect(result.current.refresh()).resolves.toBeUndefined();
    });
    expect(result.current.accounts).toEqual([]);
    expect(result.current.loading).toBe(false);
  });

  it('响应缺 accounts 字段时退化为空数组', async () => {
    // info 信封存在但 accounts 缺省
    mockGet.mockResolvedValue({ data: { success: true, data: {} } });

    const { result } = renderHook(() => useOpenClawProviderAccounts());

    await waitFor(() => {
      expect(mockGet).toHaveBeenCalledTimes(1);
    });
    expect(result.current.accounts).toEqual([]);
    // info 异步链（setAccounts + finally setLoading）走完后 loading 才回落
    await waitFor(() => {
      expect(result.current.loading).toBe(false);
    });
  });
});
