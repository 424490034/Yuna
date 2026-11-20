/**
 * SettingsPhase7TinyCard.test — 七期 Tiny 模型缓存卡契约测试。
 *
 * 覆盖：Hook 调用参数、读取态、空态、列表与汇总、两步删除、错误提示与字节格式化。
 */

import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import type { UsePhase7RuntimeState } from '../../../../../../../../../src/hooks/usePhase7Runtime';
import { SettingsPhase7TinyCard, formatBytes } from '../SettingsPhase7TinyCard';

/** Hook 替身 */
const mockUsePhase7Runtime = jest.fn();

jest.mock('../../../../../../../../../src/hooks/usePhase7Runtime', () => ({
  usePhase7Runtime: (options: unknown) => mockUsePhase7Runtime(options),
}));

/** Tiny 缓存条目测试数据 */
interface TinyCacheEntryFixture {
  /** 模型标识 */
  modelKey: string;
  /** 模型版本 */
  version: string;
  /** 质量状态 */
  status: string;
  /** 是否可用 */
  ready: boolean;
  /** 磁盘占用字节数 */
  diskBytes: number;
  /** 完整体积字节数 */
  totalBytes: number;
  /** 不可用原因 */
  reason?: string | null;
  /** 版本目录 */
  versionDir?: string | null;
}

/** Tiny 缓存列表响应测试数据 */
interface TinyCacheResponseFixture {
  /** 域标识 */
  domain: string;
  /** 缓存根目录 */
  cacheRoot: string;
  /** 缓存条目 */
  entries: TinyCacheEntryFixture[];
  /** 总磁盘占用字节数 */
  totalDiskBytes: number;
  /** 已就绪数量 */
  readyCount: number;
  /** 损坏数量 */
  corruptCount: number;
}

/** 构造缓存条目 */
function createEntry(
  overrides: Partial<TinyCacheEntryFixture> = {},
): TinyCacheEntryFixture {
  return {
    modelKey: 'qwen-tiny',
    version: '1.0.0',
    status: 'ready',
    ready: true,
    diskBytes: 1024,
    totalBytes: 1024,
    reason: null,
    versionDir: 'D:/cache/tiny/qwen-tiny/1.0.0',
    ...overrides,
  };
}

/** 构造缓存列表响应 */
function createResponse(
  overrides: Partial<TinyCacheResponseFixture> = {},
): TinyCacheResponseFixture {
  return {
    domain: 'tiny',
    cacheRoot: 'D:/cache/tiny',
    entries: [createEntry()],
    totalDiskBytes: 1536,
    readyCount: 1,
    corruptCount: 0,
    ...overrides,
  };
}

/** 构造 Hook 返回值 */
function createState(
  overrides: Partial<UsePhase7RuntimeState<TinyCacheResponseFixture>> = {},
): UsePhase7RuntimeState<TinyCacheResponseFixture> {
  // 默认成功响应数据
  const data = createResponse();
  return {
    result: { ok: true, data },
    data,
    error: null,
    loading: false,
    refresh: jest.fn(async () => ({ ok: true as const, data })),
    run: jest.fn(async () => ({ ok: true as const, data })),
    ...overrides,
  };
}

/** 渲染卡片并注入 Hook 状态 */
function renderCard(state: UsePhase7RuntimeState<TinyCacheResponseFixture>) {
  mockUsePhase7Runtime.mockReturnValue(state);
  return render(<SettingsPhase7TinyCard />);
}

beforeEach(() => {
  mockUsePhase7Runtime.mockReset();
});

describe('SettingsPhase7TinyCard 基础状态', () => {
  it('按 tiny/list/auto 调用 Hook 并展示读取中', () => {
    renderCard(createState({ loading: true, data: null, result: null }));
    expect(mockUsePhase7Runtime).toHaveBeenCalledWith({
      domain: 'tiny',
      action: 'list',
      auto: true,
    });
    expect(screen.getByText('读取中...')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '刷新列表' })).toBeDisabled();
  });

  it('无条目时展示空态', () => {
    renderCard(
      createState({
        data: createResponse({ entries: [], readyCount: 0, totalDiskBytes: 0 }),
      }),
    );
    expect(screen.getByText('暂无已安装的 Tiny 模型')).toBeInTheDocument();
  });

  it('渲染汇总信息与条目行', () => {
    renderCard(createState());
    expect(screen.getByText('缓存目录：D:/cache/tiny')).toBeInTheDocument();
    expect(screen.getByText(/已就绪 1 个/)).toHaveTextContent('损坏 0 个');
    expect(screen.getByText(/占用 1.5 KB/)).toBeInTheDocument();
    expect(screen.getByText('qwen-tiny · v1.0.0')).toBeInTheDocument();
    expect(screen.getByText(/状态：ready/)).toHaveTextContent('大小：1.0 KB');
    expect(screen.getByRole('button', { name: '删除' })).toBeInTheDocument();
  });

  it('失败时展示错误提示', () => {
    renderCard(
      createState({
        data: null,
        result: null,
        error: { ok: false, code: 'domain-error', error: '磁盘不可用' },
      }),
    );
    expect(screen.getByRole('alert')).toHaveTextContent('读取失败：磁盘不可用');
  });
});

describe('SettingsPhase7TinyCard 删除流程', () => {
  it('首次点击进入二次确认，取消后恢复删除按钮', () => {
    renderCard(createState());
    fireEvent.click(screen.getByRole('button', { name: '删除' }));
    expect(screen.getByRole('button', { name: '确认删除' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '取消' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '取消' }));
    expect(screen.getByRole('button', { name: '删除' })).toBeInTheDocument();
  });

  it('确认删除调用 run 并在成功后 refresh 与展示提示', async () => {
    // 默认数据
    const data = createResponse();
    // 删除动作
    const run = jest.fn(async () => ({ ok: true as const, data }));
    // 刷新动作
    const refresh = jest.fn(async () => ({ ok: true as const, data }));
    renderCard(createState({ run, refresh }));

    fireEvent.click(screen.getByRole('button', { name: '删除' }));
    fireEvent.click(screen.getByRole('button', { name: '确认删除' }));

    await waitFor(() =>
      expect(run).toHaveBeenCalledWith('delete', {
        modelKey: 'qwen-tiny',
        version: '1.0.0',
      }),
    );
    await waitFor(() => expect(refresh).toHaveBeenCalledTimes(1));
    expect(await screen.findByText('删除成功，列表已刷新')).toBeInTheDocument();
  });
});

describe('formatBytes', () => {
  it('覆盖 B/KB/MB/GB 分级', () => {
    expect(formatBytes(0)).toBe('0 B');
    expect(formatBytes(512)).toBe('512 B');
    expect(formatBytes(2048)).toBe('2.0 KB');
    expect(formatBytes(3 * 1024 * 1024)).toBe('3.0 MB');
    expect(formatBytes(2 * 1024 * 1024 * 1024)).toBe('2.0 GB');
  });
});
