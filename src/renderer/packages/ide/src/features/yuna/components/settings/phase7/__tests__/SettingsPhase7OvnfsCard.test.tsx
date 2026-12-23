/**
 * SettingsPhase7OvnfsCard.test — OVNFS 工作区卡片契约测试。
 *
 * 覆盖：状态渲染、活动/已释放任务、空态、释放与清理载荷、错误提示与加载禁用。
 */

import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import type { UsePhase7RuntimeState } from '../../../../../../../../agent-chat/src/hooks/usePhase7Runtime';
import { SettingsPhase7OvnfsCard } from '../../../../../../../../agent-chat/src/components/settings/phase7/SettingsPhase7OvnfsCard';

/** Hook 替身 */
const mockUsePhase7Runtime = jest.fn();

jest.mock('../../../../../../../../agent-chat/src/hooks/usePhase7Runtime', () => ({
  usePhase7Runtime: (options: unknown) => mockUsePhase7Runtime(options),
}));

/** 任务摘要测试数据 */
interface OvnfsTaskFixture {
  taskId: string;
  backend: string;
  workspaceRoot: string;
  status: string;
  owner: { id: string };
  createdAt: number;
}

/** 后端状态响应测试数据 */
interface OvnfsStatusFixture {
  ok: boolean;
  backend: string;
  reason: string;
  fallback: boolean;
  message: string;
  ovnfsEnabled: boolean;
  maxOvnfsTasks: number;
  activeTasks: number;
  releasedTasks: number;
  worktreeTasks: number;
  ovnfsTasks: number;
}

/** 注册表响应测试数据 */
interface OvnfsRegistryFixture {
  active: OvnfsTaskFixture[];
  released: OvnfsTaskFixture[];
}

/** 运行时载荷测试数据 */
type OvnfsPayloadFixture = OvnfsStatusFixture | OvnfsRegistryFixture;

/** 构造任务摘要 */
function createTask(overrides: Partial<OvnfsTaskFixture> = {}): OvnfsTaskFixture {
  return {
    taskId: 'task-active',
    backend: 'worktree',
    workspaceRoot: 'D:/workspace/task-active',
    status: 'active',
    owner: { id: 'owner-1' },
    createdAt: 1700000000000,
    ...overrides,
  };
}

/** 构造状态响应 */
function createStatus(overrides: Partial<OvnfsStatusFixture> = {}): OvnfsStatusFixture {
  return {
    ok: true,
    backend: 'worktree',
    reason: 'ovnfs_disabled',
    fallback: false,
    message: '使用默认工作树后端',
    ovnfsEnabled: false,
    maxOvnfsTasks: 8,
    activeTasks: 2,
    releasedTasks: 1,
    worktreeTasks: 1,
    ovnfsTasks: 1,
    ...overrides,
  };
}

/** 构造注册表响应 */
function createRegistry(overrides: Partial<OvnfsRegistryFixture> = {}): OvnfsRegistryFixture {
  return {
    active: [createTask()],
    released: [createTask({ taskId: 'task-released', status: 'released' })],
    ...overrides,
  };
}

/** 构造 Hook 返回值 */
function createState(
  overrides: Partial<UsePhase7RuntimeState<OvnfsPayloadFixture>> = {},
): UsePhase7RuntimeState<OvnfsPayloadFixture> {
  /** 默认状态响应 */
  const data = createStatus();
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
function renderCard(state: UsePhase7RuntimeState<OvnfsPayloadFixture>) {
  mockUsePhase7Runtime.mockReturnValue(state);
  return render(<SettingsPhase7OvnfsCard />);
}

beforeEach(() => {
  mockUsePhase7Runtime.mockReset();
});

describe('SettingsPhase7OvnfsCard 状态展示', () => {
  it('按 ovnfs/status/auto 调用 Hook 并展示后端状态', async () => {
    /** 注入的 Hook 状态 */
    const state = createState();
    renderCard(state);
    expect(mockUsePhase7Runtime).toHaveBeenCalledWith({
      domain: 'ovnfs',
      action: 'status',
      auto: true,
    });
    expect(screen.getByText('OVNFS 工作区')).toBeInTheDocument();
    expect(screen.getByText(/后端：worktree/)).toBeInTheDocument();
    expect(screen.getByText(/活跃 2/)).toHaveTextContent('已释放 1');
    await waitFor(() =>
      expect(state.run).toHaveBeenCalledWith('list', { includeReleased: true }),
    );
  });

  it('渲染活动任务与已释放任务', async () => {
    renderCard(createState({ data: createRegistry() }));
    expect(screen.getByText('task-active')).toBeInTheDocument();
    expect(screen.getByText(/所有者：owner-1/)).toHaveTextContent('D:/workspace/task-active');
    expect(screen.getByText('task-released')).toBeInTheDocument();
    expect(screen.getByText('释放')).toBeInTheDocument();
  });

  it('无活动任务时展示空态', () => {
    renderCard(createState({ data: createRegistry({ active: [], released: [] }) }));
    expect(screen.getByText('暂无活动任务')).toBeInTheDocument();
  });
});

describe('SettingsPhase7OvnfsCard 释放流程', () => {
  it('二次确认后按任务标识调用 release 并刷新', async () => {
    /** 注入的 Hook 状态 */
    const state = createState({ data: createRegistry() });
    renderCard(state);

    fireEvent.click(screen.getByRole('button', { name: '释放' }));
    expect(screen.getByRole('button', { name: '确认释放' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '确认释放' }));

    await waitFor(() =>
      expect(state.run).toHaveBeenCalledWith('release', {
        taskId: 'task-active',
        success: true,
      }),
    );
    await waitFor(() =>
      expect(state.run).toHaveBeenCalledWith('list', { includeReleased: true }),
    );
    expect(state.run).toHaveBeenCalledWith('status', {});
    expect(await screen.findByText('释放成功，列表已刷新')).toBeInTheDocument();
  });

  it('取消后恢复释放按钮且不发起请求', () => {
    /** 注入的 Hook 状态 */
    const state = createState({ data: createRegistry() });
    renderCard(state);

    fireEvent.click(screen.getByRole('button', { name: '释放' }));
    fireEvent.click(screen.getByRole('button', { name: '取消' }));
    expect(screen.getByRole('button', { name: '释放' })).toBeInTheDocument();
    expect(state.run).not.toHaveBeenCalledWith('release', expect.anything());
  });

  it('确认清理全部调用 cleanupAll 并刷新', async () => {
    /** 注入的 Hook 状态 */
    const state = createState({ data: createRegistry() });
    renderCard(state);

    fireEvent.click(screen.getByRole('button', { name: '清理全部' }));
    expect(screen.getByRole('button', { name: '确认清理' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '确认清理' }));

    await waitFor(() =>
      expect(state.run).toHaveBeenCalledWith('cleanupAll', { success: true }),
    );
    await waitFor(() =>
      expect(state.run).toHaveBeenCalledWith('list', { includeReleased: true }),
    );
    expect(await screen.findByText('清理完成，列表已刷新')).toBeInTheDocument();
  });
});

describe('SettingsPhase7OvnfsCard 异常与加载', () => {
  it('RPC 错误以 alert 展示', () => {
    renderCard(
      createState({
        data: null,
        result: null,
        error: { ok: false, code: 'domain-error', error: '连接失败' },
      }),
    );
    expect(screen.getByRole('alert')).toHaveTextContent('读取失败：连接失败');
  });

  it('加载中展示读取中并禁用动作', () => {
    renderCard(createState({ data: null, result: null, loading: true }));
    expect(screen.getByText('读取中...')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '刷新' })).toBeDisabled();
    expect(screen.getByRole('button', { name: '清理全部' })).toBeDisabled();
  });
});
