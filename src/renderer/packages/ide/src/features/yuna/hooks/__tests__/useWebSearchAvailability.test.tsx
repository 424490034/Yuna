/**
 * useWebSearchAvailability.test — 联网搜索入口可用性
 * 覆盖：开启状态/搜索源类型/Key 判定，配置变更与窗口聚焦触发重取
 */
import { act, renderHook, waitFor } from '@testing-library/react';
import type { WebSearchStoreConfig } from '../../../../../../agent-chat/src/apis/builtinTools';
import {
  isWebSearchAvailable,
  notifyWebSearchConfigChanged,
  useWebSearchAvailability,
} from '../../../../../../agent-chat/src/hooks/useWebSearchAvailability';

// info 当前配置替身（事件重取时读取最新值）
let mockConfig: WebSearchStoreConfig | undefined;
// info 重取 mock（读取替身并回写 hook 状态）
const mockRefetch = jest.fn();

// info 查询 hook 替身：保持状态以便验证事件重取后的重算
jest.mock('../../../../../../agent-chat/src/apis/builtinTools', () => {
  const React = jest.requireActual('react') as typeof import('react');
  return {
    useWebSearchConfigQuery: () => {
      const [data, setData] = React.useState<WebSearchStoreConfig | undefined>(mockConfig);
      mockRefetch.mockImplementation(async () => {
        setData(mockConfig);
        return { data: { data: mockConfig } };
      });
      return [{ data: { data } }, mockRefetch];
    },
  };
});

/** 构造一条搜索源 */
function buildProvider(overrides: Partial<WebSearchStoreConfig['providers'][number]> = {}) {
  return {
    id: 'jina',
    name: 'Jina AI',
    type: 'search' as const,
    apiKey: '',
    baseUrl: 'https://s.jina.ai',
    enabled: true,
    ...overrides,
  };
}

/** 构造整份配置 */
function buildConfig(overrides: Partial<WebSearchStoreConfig> = {}): WebSearchStoreConfig {
  return {
    enabled: true,
    defaultSearchProvider: 'jina',
    defaultFetchProvider: 'jina-reader',
    providers: [buildProvider()],
    ...overrides,
  };
}

beforeEach(() => {
  jest.clearAllMocks();
  mockConfig = undefined;
});

describe('isWebSearchAvailable 判定规则', () => {
  // info 未开启联网搜索
  it('未开启时不展示', () => {
    expect(isWebSearchAvailable(buildConfig({ enabled: false }))).toBe(false);
  });

  // info 开启但搜索源没有 Key（免费链按未配置处理）
  it('开启但无 Key 时不展示', () => {
    expect(isWebSearchAvailable(buildConfig())).toBe(false);
  });

  // info 搜索源被禁用
  it('搜索源被禁用时不展示', () => {
    const config = buildConfig({ providers: [buildProvider({ apiKey: 'key', enabled: false })] });
    expect(isWebSearchAvailable(config)).toBe(false);
  });

  // info 仅抓取源有 Key 不算可用搜索源
  it('仅抓取源配置 Key 时不展示', () => {
    const config = buildConfig({
      providers: [buildProvider({ id: 'jina-reader', type: 'fetch', apiKey: 'key' })],
    });
    expect(isWebSearchAvailable(config)).toBe(false);
  });

  // info 开启且有启用搜索源的 Key
  it('开启且有 Key 时展示', () => {
    const config = buildConfig({ providers: [buildProvider({ apiKey: 'jina-key' })] });
    expect(isWebSearchAvailable(config)).toBe(true);
  });
});

describe('useWebSearchAvailability 配置刷新', () => {
  // info 初始配置未开启时不展示
  it('未开启时不展示入口', () => {
    mockConfig = buildConfig({ enabled: false, providers: [buildProvider({ apiKey: 'key' })] });
    const { result } = renderHook(() => useWebSearchAvailability());

    expect(result.current.loaded).toBe(true);
    expect(result.current.available).toBe(false);
  });

  // info 配置变更事件触发重取并按新配置重算
  it('配置变更事件触发重取并重算可用性', async () => {
    mockConfig = buildConfig();
    const { result } = renderHook(() => useWebSearchAvailability());
    expect(result.current.available).toBe(false);

    mockConfig = buildConfig({ providers: [buildProvider({ apiKey: 'jina-key' })] });
    act(() => {
      notifyWebSearchConfigChanged();
    });

    await waitFor(() => expect(mockRefetch).toHaveBeenCalled());
    await waitFor(() => expect(result.current.available).toBe(true));
  });

  // info 窗口重新聚焦时重取一次
  it('窗口聚焦时重取配置', async () => {
    mockConfig = buildConfig();
    renderHook(() => useWebSearchAvailability());

    act(() => {
      window.dispatchEvent(new Event('focus'));
    });

    await waitFor(() => expect(mockRefetch).toHaveBeenCalled());
  });
});
