// info binary API hooks 测试
// info 验证 6 个 binary 端点 hooks 的 url/method/manual 契约
import { renderHook } from '@testing-library/react';
import { NodeIPCServerUrl } from '../../../consts/request';
import {
  useBinaryPreferenceQuery,
  useBinaryPreferenceEdit,
  useBinaryPreferenceReset,
  useCustomToolAdd,
  useCustomToolRemove,
  useToolSnapshots,
  useToolDependents,
} from '../binary';

// info 模拟 useRequest
const mockRun = jest.fn();
const mockUseRequest = jest.fn();

jest.mock('../../../hooks/useRequest', () => ({
  useRequest: (...args: unknown[]) => mockUseRequest(...args),
}));

describe('binary API hooks', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockRun.mockReturnValue(new Promise<never>(() => {}));
    mockUseRequest.mockReturnValue([{ loading: false }, mockRun]);
  });

  it('useBinaryPreferenceQuery 走 BinaryPreferenceQuery + manual:false', () => {
    renderHook(() => useBinaryPreferenceQuery());
    expect(mockUseRequest).toHaveBeenCalledWith(
      { url: NodeIPCServerUrl.BinaryPreferenceQuery, method: 'post' },
      { manual: false },
    );
  });

  it('useBinaryPreferenceEdit 走 BinaryPreferenceEdit + manual:true', () => {
    renderHook(() => useBinaryPreferenceEdit());
    expect(mockUseRequest).toHaveBeenCalledWith(
      { url: NodeIPCServerUrl.BinaryPreferenceEdit, method: 'post' },
      { manual: true },
    );
  });

  it('useBinaryPreferenceReset 走 BinaryPreferenceReset + manual:true', () => {
    renderHook(() => useBinaryPreferenceReset());
    expect(mockUseRequest).toHaveBeenCalledWith(
      { url: NodeIPCServerUrl.BinaryPreferenceReset, method: 'post' },
      { manual: true },
    );
  });

  it('useCustomToolAdd 走 BinaryCustomToolAdd + manual:true', () => {
    renderHook(() => useCustomToolAdd());
    expect(mockUseRequest).toHaveBeenCalledWith(
      { url: NodeIPCServerUrl.BinaryCustomToolAdd, method: 'post' },
      { manual: true },
    );
  });

  it('useCustomToolRemove 走 BinaryCustomToolRemove + manual:true', () => {
    renderHook(() => useCustomToolRemove());
    expect(mockUseRequest).toHaveBeenCalledWith(
      { url: NodeIPCServerUrl.BinaryCustomToolRemove, method: 'post' },
      { manual: true },
    );
  });

  it('useToolSnapshots 走 BinaryToolSnapshots + manual:true', () => {
    renderHook(() => useToolSnapshots());
    expect(mockUseRequest).toHaveBeenCalledWith(
      { url: NodeIPCServerUrl.BinaryToolSnapshots, method: 'post' },
      { manual: true },
    );
  });

  it('useToolDependents 走 BinaryToolDependents + manual:true', () => {
    renderHook(() => useToolDependents());
    expect(mockUseRequest).toHaveBeenCalledWith(
      { url: NodeIPCServerUrl.BinaryToolDependents, method: 'post' },
      { manual: true },
    );
  });
});
