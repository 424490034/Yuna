/**
 * SettingsPhase7ProToolsCard.test — 七期专业工具状态卡契约测试。
 *
 * 覆盖：Hook 调用参数、列表与计数、状态文案、刷新、错误、读取态与空态。
 */

import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import type { UsePhase7RuntimeState } from '../../../../../../../../agent-chat/src/hooks/usePhase7Runtime';
import { SettingsPhase7ProToolsCard } from '../../../../../../../../agent-chat/src/components/settings/phase7/SettingsPhase7ProToolsCard';

/** Hook 替身 */
const mockUsePhase7Runtime = jest.fn();

jest.mock('../../../../../../../../agent-chat/src/hooks/usePhase7Runtime', () => ({
  usePhase7Runtime: (options: unknown) => mockUsePhase7Runtime(options),
}));

/** 专业工具状态测试数据 */
interface ProToolStatusItemFixture {
  /** 工具标识 */
  id: string;
  /** 展示名称 */
  displayName: string;
  /** 工具说明 */
  description: string;
  /** 是否已启用 */
  enabled: boolean;
  /** 是否可用 */
  available: boolean;
  /** 可执行文件路径 */
  executablePath: string | null;
  /** 安装提示 */
  installHint: string;
  /** 不可用原因 */
  unavailableReason: string | null;
}

/** 专业工具状态响应测试数据 */
interface ProToolsStatusResponseFixture {
  /** 是否允许联网 */
  networkEnabled: boolean;
  /** 已启用数量 */
  enabledCount: number;
  /** 可用数量 */
  availableCount: number;
  /** 工具列表 */
  tools: ProToolStatusItemFixture[];
}

/** 构造单个专业工具状态 */
function createTool(
  overrides: Partial<ProToolStatusItemFixture> = {},
): ProToolStatusItemFixture {
  return {
    id: 'markit',
    displayName: 'Markit',
    description: 'Markdown 处理工具',
    enabled: true,
    available: true,
    executablePath: 'D:/tools/markit.exe',
    installHint: '请安装 Markit',
    unavailableReason: null,
    ...overrides,
  };
}

/** 构造专业工具状态响应 */
function createResponse(
  overrides: Partial<ProToolsStatusResponseFixture> = {},
): ProToolsStatusResponseFixture {
  return {
    networkEnabled: false,
    enabledCount: 1,
    availableCount: 1,
    tools: [createTool()],
    ...overrides,
  };
}

/** 构造 Hook 返回值 */
function createState(
  overrides: Partial<UsePhase7RuntimeState<ProToolsStatusResponseFixture>> = {},
): UsePhase7RuntimeState<ProToolsStatusResponseFixture> {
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
function renderCard(state: UsePhase7RuntimeState<ProToolsStatusResponseFixture>) {
  mockUsePhase7Runtime.mockReturnValue(state);
  return render(<SettingsPhase7ProToolsCard />);
}

beforeEach(() => {
  mockUsePhase7Runtime.mockReset();
});

describe('SettingsPhase7ProToolsCard 基础状态', () => {
  it('按 proTools/status/auto 调用 Hook 并展示标题与说明', () => {
    renderCard(createState());
    expect(mockUsePhase7Runtime).toHaveBeenCalledWith({
      domain: 'proTools',
      action: 'status',
      auto: true,
    });
    expect(screen.getByText('专业工具')).toBeInTheDocument();
    expect(screen.getByText(/Markit\/Stencil\/Sharpshooter/)).toBeInTheDocument();
  });

  it('展示汇总计数与网络允许状态', () => {
    renderCard(
      createState({
        data: createResponse({
          networkEnabled: true,
          enabledCount: 2,
          availableCount: 1,
          tools: [createTool(), createTool({ id: 'stencil', displayName: 'Stencil' })],
        }),
      }),
    );
    expect(screen.getByText('已启用 2 个，可用 1 个，网络 允许')).toBeInTheDocument();
  });

  it('展示读取中并禁用刷新按钮', () => {
    renderCard(createState({ loading: true, data: null, result: null }));
    expect(screen.getByText('读取中...')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '刷新' })).toBeDisabled();
  });

  it('无工具时展示空态', () => {
    renderCard(
      createState({
        data: createResponse({ enabledCount: 0, availableCount: 0, tools: [] }),
      }),
    );
    expect(screen.getByText('未注册专业工具')).toBeInTheDocument();
  });

  it('读取失败时展示错误提示', () => {
    renderCard(
      createState({
        data: null,
        result: null,
        error: { ok: false, code: 'domain-error', error: '注册表不可用' },
      }),
    );
    expect(screen.getByRole('alert')).toHaveTextContent('读取失败：注册表不可用');
  });
});

describe('SettingsPhase7ProToolsCard 工具列表', () => {
  it('渲染工具状态、路径、安装提示与不可用原因', () => {
    renderCard(
      createState({
        data: createResponse({
          enabledCount: 1,
          availableCount: 1,
          tools: [
            createTool(),
            createTool({
              id: 'stencil',
              displayName: 'Stencil',
              description: '批注处理工具',
              enabled: false,
              available: false,
              executablePath: null,
              installHint: '请安装 Stencil',
              unavailableReason: '未检测到可执行文件',
            }),
          ],
        }),
      }),
    );
    expect(screen.getByText('Markit')).toBeInTheDocument();
    expect(screen.getByText('D:/tools/markit.exe')).toBeInTheDocument();
    expect(screen.getByText('请安装 Markit')).toBeInTheDocument();
    expect(screen.getByText('Stencil')).toBeInTheDocument();
    expect(screen.getByText('未配置')).toBeInTheDocument();
    expect(screen.getByText('请安装 Stencil')).toBeInTheDocument();
    expect(screen.getByText('未检测到可执行文件')).toBeInTheDocument();
  });

  it('分别展示已启用/未启用与可用/不可用文案', () => {
    renderCard(
      createState({
        data: createResponse({
          tools: [
            createTool(),
            createTool({ id: 'stencil', displayName: 'Stencil', enabled: false, available: false }),
          ],
        }),
      }),
    );
    expect(screen.getByText('已启用')).toBeInTheDocument();
    expect(screen.getByText('未启用')).toBeInTheDocument();
    expect(screen.getByText('可用')).toBeInTheDocument();
    expect(screen.getByText('不可用')).toBeInTheDocument();
  });

  it('点击刷新调用 status 动作', async () => {
    // 默认响应数据
    const data = createResponse();
    // 刷新动作替身
    const run = jest.fn(async () => ({ ok: true as const, data }));
    renderCard(createState({ run }));

    fireEvent.click(screen.getByRole('button', { name: '刷新' }));

    await waitFor(() => expect(run).toHaveBeenCalledWith('status'));
  });
});
