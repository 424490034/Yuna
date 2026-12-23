/**
 * SettingsPhase7WebkitCard.test — WebKit 宿主状态卡片契约测试。
 *
 * 覆盖：加载态、可用响应、不可用响应、刷新与 RPC 错误提示。
 */

import { fireEvent, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom';
import type { UsePhase7RuntimeState } from '../../../../../../../../agent-chat/src/hooks/usePhase7Runtime';
import { SettingsPhase7WebkitCard } from '../../../../../../../../agent-chat/src/components/settings/phase7/SettingsPhase7WebkitCard';

/** Hook 模拟 */
const mockUsePhase7Runtime = jest.fn();

jest.mock('../../../../../../../../agent-chat/src/hooks/usePhase7Runtime', () => ({
  usePhase7Runtime: (options: unknown) => mockUsePhase7Runtime(options),
}));

/** WebKit 探测响应替身 */
interface WebkitStatusResponse {
  /** 能力域标识 */
  domain: string;
  /** 宿主是否可用 */
  available: boolean;
  /** 可执行文件绝对路径 */
  executablePath?: string;
  /** 实测版本 */
  version?: string;
  /** 安装目录 */
  installDir?: string;
  /** 版本记录文件 */
  versionFile?: string;
  /** 记录版本 */
  recordedVersion?: string;
  /** 记录版本是否与实测版本不一致 */
  stale: boolean;
  /** 失败原因标识 */
  failure?: string;
  /** 失败详情 */
  detail?: string;
}

/** 构造 Hook 返回值 */
function createState(
  overrides: Partial<UsePhase7RuntimeState<WebkitStatusResponse>> = {},
): UsePhase7RuntimeState<WebkitStatusResponse> {
  /** 空操作失败结果 */
  const noopResult = { ok: false as const, code: 'domain-error' as const, error: 'noop' };
  return {
    result: null,
    data: null,
    error: null,
    loading: false,
    refresh: jest.fn(async () => noopResult),
    run: jest.fn(async () => noopResult),
    ...overrides,
  };
}

/** 渲染卡片 */
function renderCard(state: UsePhase7RuntimeState<WebkitStatusResponse>) {
  mockUsePhase7Runtime.mockReturnValue(state);
  return render(<SettingsPhase7WebkitCard />);
}

describe('SettingsPhase7WebkitCard', () => {
  beforeEach(() => {
    mockUsePhase7Runtime.mockReset();
  });

  it('请求 webkit 状态并在加载时展示检测中', () => {
    renderCard(createState({ loading: true }));
    expect(mockUsePhase7Runtime).toHaveBeenCalledWith({
      domain: 'webkit',
      action: 'status',
      auto: true,
      payload: { versionTimeoutMs: 3000 },
    });
    expect(screen.getByText('WebKit 宿主')).toBeInTheDocument();
    expect(screen.getAllByText('检测中...').length).toBeGreaterThan(0);
    expect(screen.getByRole('button', { name: '检测中...' })).toBeDisabled();
  });

  it('可用响应展示版本、可执行文件与安装目录', () => {
    renderCard(
      createState({
        data: {
          domain: 'webkit',
          available: true,
          version: '1.2.3',
          executablePath: '/opt/abkit/host',
          installDir: '/opt/abkit',
          recordedVersion: '1.2.2',
          stale: true,
        },
      }),
    );
    expect(screen.getByText('是')).toBeInTheDocument();
    expect(screen.getByText('1.2.3')).toBeInTheDocument();
    expect(screen.getByText('/opt/abkit/host')).toBeInTheDocument();
    expect(screen.getByText('/opt/abkit')).toBeInTheDocument();
    expect(screen.getByText('1.2.2')).toBeInTheDocument();
    expect(screen.getByText('版本记录已过期')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '刷新状态' })).toBeEnabled();
  });

  it('不可用响应展示失败原因与未检测提示', () => {
    renderCard(
      createState({
        data: {
          domain: 'webkit',
          available: false,
          failure: 'missing',
          detail: 'webkit host not found: /opt/abkit/host',
          executablePath: '/opt/abkit/host',
          installDir: '/opt/abkit',
          stale: false,
        },
      }),
    );
    expect(screen.getByText('否')).toBeInTheDocument();
    expect(screen.getByText(/missing/)).toBeInTheDocument();
    expect(screen.getByText(/webkit host not found/)).toBeInTheDocument();
    expect(screen.getByText('未检测到可用的 WebKit 宿主。')).toBeInTheDocument();
  });

  it('点击刷新状态调用 refresh', () => {
    const state = createState({
      data: { domain: 'webkit', available: true, stale: false },
    });
    renderCard(state);
    fireEvent.click(screen.getByRole('button', { name: '刷新状态' }));
    expect(state.refresh).toHaveBeenCalledTimes(1);
  });

  it('RPC 错误以 alert 展示', () => {
    renderCard(
      createState({
        error: { ok: false, code: 'transport-error', error: '连接失败' },
      }),
    );
    expect(screen.getByRole('alert')).toHaveTextContent('连接失败');
  });
});
