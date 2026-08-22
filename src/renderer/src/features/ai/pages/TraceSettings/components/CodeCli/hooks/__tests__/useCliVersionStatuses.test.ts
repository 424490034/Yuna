// src/renderer/src/features/ai/pages/TraceSettings/components/CodeCli/hooks/__tests__/useCliVersionStatuses.test.ts
// info useCliVersionStatuses 并入 useToolSnapshots 的契约测试（应用事实 fact 透传）
import { renderHook, waitFor } from '@testing-library/react';
import { CodeCli, CodeCliConfigs } from '../../../../../../../../../../shared/types/codeCli';
import { useCliVersionStatuses } from '../useCliVersionStatuses';

// info mock useToolSnapshots（返回 [result, fetch]；fetch 由每个用例定制）
const mockGetSnapshots = jest.fn();

jest.mock('../../../../../../../../apis/aiRuntime/binary', () => ({
  useToolSnapshots: () => [{}, mockGetSnapshots],
}));

// info mock useGetLatestCodeCliVersion：latest 拉取返回空版本（避免 undefined 结果使 setLatestMap 崩溃）
const mockGetLatest = jest.fn().mockResolvedValue({ data: { data: { version: null } } });

jest.mock('../../../../../../../../apis/aiRuntime/codeCli', () => ({
  useGetLatestCodeCliVersion: () => [{ data: undefined }, mockGetLatest],
}));

describe('useCliVersionStatuses 应用事实（applicationFact）', () => {
  // info 已安装 configs（latest 拉取分支触发，但不影响 fact 断言）
  const installedConfigs: CodeCliConfigs = {
    [CodeCli.CLAUDE_CODE]: { installStatus: 'installed', version: '1.2.3', providers: {}, current: null },
  };

  // info 自定义工具名 configs（string 键，验证不再依赖枚举）
  const customConfigs = {
    'my-cli': { installStatus: 'installed', version: '1.0.0' },
  } as unknown as CodeCliConfigs;

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('applied 事实注入 VersionStatus.applicationFact', async () => {
    mockGetSnapshots.mockResolvedValue({
      data: {
        data: {
          [CodeCli.CLAUDE_CODE]: { fact: { status: 'applied', version: '1.2.3' } },
        },
      },
    });
    const { result } = renderHook(() => useCliVersionStatuses([CodeCli.CLAUDE_CODE], installedConfigs));
    await waitFor(() => {
      expect(result.current[CodeCli.CLAUDE_CODE]?.applicationFact).toEqual({
        status: 'applied',
        version: '1.2.3',
      });
    });
  });

  it('broken/conflict 事实透传', async () => {
    mockGetSnapshots.mockResolvedValue({
      data: {
        data: {
          [CodeCli.CLAUDE_CODE]: { fact: { status: 'conflict' } },
        },
      },
    });
    const { result } = renderHook(() => useCliVersionStatuses([CodeCli.CLAUDE_CODE], installedConfigs));
    await waitFor(() => {
      expect(result.current[CodeCli.CLAUDE_CODE]?.applicationFact).toEqual({ status: 'conflict' });
    });
  });

  it('快照为空时 applicationFact undefined', async () => {
    mockGetSnapshots.mockResolvedValue({ data: { data: {} } });
    const { result } = renderHook(() => useCliVersionStatuses([CodeCli.CLAUDE_CODE], installedConfigs));
    await waitFor(() => {
      expect(mockGetSnapshots).toHaveBeenCalled();
    });
    expect(result.current[CodeCli.CLAUDE_CODE]?.applicationFact).toBeUndefined();
  });

  it('toolIds 传自定义工具名时 applicationFact 按名注入', async () => {
    mockGetSnapshots.mockResolvedValue({
      data: {
        data: {
          'my-cli': { fact: { status: 'applied', version: '1.0.0' } },
        },
      },
    });
    const { result } = renderHook(() => useCliVersionStatuses(['my-cli'], customConfigs));
    await waitFor(() => {
      expect(result.current['my-cli']?.applicationFact).toEqual({
        status: 'applied',
        version: '1.0.0',
      });
    });
  });

  it('自定义工具名快照为空时 applicationFact undefined', async () => {
    mockGetSnapshots.mockResolvedValue({ data: { data: {} } });
    const { result } = renderHook(() => useCliVersionStatuses(['my-cli'], customConfigs));
    await waitFor(() => {
      expect(mockGetSnapshots).toHaveBeenCalled();
    });
    expect(result.current['my-cli']?.applicationFact).toBeUndefined();
  });
});
