/**
 * SettingsPhase7OvnfsPrepareCard.test — 七期 OVNFS 准备任务卡片契约测试。
 *
 * 覆盖：Hook 调用参数、允许根目录回退、自定义负载、禁用校验、加载态、错误告警与结果渲染。
 */

import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import type { UsePhase7RuntimeState } from '../../../../../../../../agent-chat/src/hooks/usePhase7Runtime';
import { SettingsPhase7OvnfsPrepareCard } from '../../../../../../../../agent-chat/src/components/settings/phase7/SettingsPhase7OvnfsPrepareCard';

/** Hook 替身 */
const mockUsePhase7Runtime = jest.fn();

jest.mock('../../../../../../../../agent-chat/src/hooks/usePhase7Runtime', () => ({
  usePhase7Runtime: (options: unknown) => mockUsePhase7Runtime(options),
}));

/** 准备结果测试数据 */
interface PrepareResultFixture {
  /** 域标识 */
  domain: string;
  /** 任务标识 */
  taskId: string;
  /** 工作区根目录 */
  workspaceRoot: string;
}

/** 构造准备结果 */
function createResult(overrides: Partial<PrepareResultFixture> = {}): PrepareResultFixture {
  return {
    domain: 'ovnfs',
    taskId: 'task-1',
    workspaceRoot: '/workspace/task-1',
    ...overrides,
  };
}

/** 构造 Hook 返回值 */
function createState(
  overrides: Partial<UsePhase7RuntimeState<PrepareResultFixture>> = {},
): UsePhase7RuntimeState<PrepareResultFixture> {
  /** 默认成功结果 */
  const data = createResult();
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
function renderCard(state: UsePhase7RuntimeState<PrepareResultFixture>) {
  mockUsePhase7Runtime.mockReturnValue(state);
  return render(<SettingsPhase7OvnfsPrepareCard />);
}

/** 填写任务标识与主根目录 */
function fillRequired(taskId = 'task-1', mainRoot = '/workspace/main') {
  fireEvent.change(screen.getByLabelText('任务 ID'), { target: { value: taskId } });
  fireEvent.change(screen.getByLabelText('主工作区根目录'), {
    target: { value: mainRoot },
  });
}

beforeEach(() => {
  mockUsePhase7Runtime.mockReset();
});

describe('SettingsPhase7OvnfsPrepareCard 基础状态', () => {
  it('以 ovnfs 手动模式调用 Hook 并展示中文文案', () => {
    renderCard(createState());
    expect(mockUsePhase7Runtime).toHaveBeenCalledWith({ domain: 'ovnfs' });
    expect(screen.getByText('OVNFS 准备任务')).toBeInTheDocument();
    expect(
      screen.getByText(
        '为指定任务准备隔离工作区，默认使用 worktree；启用 OVNFS 时按可用性选择后端。',
      ),
    ).toBeInTheDocument();
    expect(screen.getByText('允许根目录（每行一个）')).toBeInTheDocument();
    expect(screen.getByText('访问模式')).toBeInTheDocument();
    expect(screen.getByText('单文件上限')).toBeInTheDocument();
    expect(screen.getByRole('switch', { name: '启用 OVNFS' })).toBeInTheDocument();
    expect(screen.getByRole('switch', { name: 'OVNFS 可用' })).toBeInTheDocument();
    expect(screen.getByRole('switch', { name: 'Worktree 可用' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '准备任务' })).toBeDisabled();
    expect(screen.getByRole('button', { name: '重置' })).toBeEnabled();
  });

  it('缺少任务标识或主根目录不是绝对路径时禁用准备', () => {
    renderCard(createState());
    /** 准备按钮 */
    const prepare = screen.getByRole('button', { name: '准备任务' });
    expect(prepare).toBeDisabled();

    fireEvent.change(screen.getByLabelText('任务 ID'), { target: { value: 'task-1' } });
    expect(prepare).toBeDisabled();

    fireEvent.change(screen.getByLabelText('主工作区根目录'), {
      target: { value: 'relative/path' },
    });
    expect(prepare).toBeDisabled();

    fireEvent.change(screen.getByLabelText('主工作区根目录'), {
      target: { value: '/workspace/main' },
    });
    expect(prepare).toBeEnabled();
  });
});

describe('SettingsPhase7OvnfsPrepareCard 准备负载', () => {
  it('允许根目录为空时回退主根并提交完整负载', async () => {
    /** 准备工作区调用 */
    const run = jest.fn(async () => ({ ok: true as const, data: createResult() }));
    renderCard(createState({ run }));

    fillRequired();
    fireEvent.click(screen.getByRole('button', { name: '准备任务' }));

    await waitFor(() =>
      expect(run).toHaveBeenCalledWith('prepare', {
        taskId: 'task-1',
        mainRoot: '/workspace/main',
        policy: {
          enabled: false,
          allowedRoots: ['/workspace/main'],
          accessMode: 'read',
          maxFileSizeBytes: 5 * 1024 * 1024,
          allowNetwork: false,
        },
        ovnfsAvailable: true,
        worktreeAvailable: true,
      }),
    );
    expect(await screen.findByText('任务工作区已准备')).toBeInTheDocument();
  });

  it('自定义根目录、读写模式、单文件上限与开关进入负载', async () => {
    /** 准备工作区调用 */
    const run = jest.fn(async () => ({ ok: true as const, data: createResult() }));
    renderCard(createState({ run }));

    fillRequired('task-2', '/workspace/main');
    fireEvent.change(screen.getByLabelText('允许根目录（每行一个）'), {
      target: { value: ' /workspace/a \n\n /workspace/b \n' },
    });
    fireEvent.change(screen.getByLabelText('访问模式'), { target: { value: 'write' } });
    fireEvent.change(screen.getByLabelText('单文件上限'), { target: { value: '2048' } });
    fireEvent.click(screen.getByRole('switch', { name: '启用 OVNFS' }));
    fireEvent.click(screen.getByRole('switch', { name: 'OVNFS 可用' }));
    fireEvent.click(screen.getByRole('switch', { name: 'Worktree 可用' }));
    fireEvent.click(screen.getByRole('button', { name: '准备任务' }));

    await waitFor(() =>
      expect(run).toHaveBeenCalledWith('prepare', {
        taskId: 'task-2',
        mainRoot: '/workspace/main',
        policy: {
          enabled: true,
          allowedRoots: ['/workspace/a', '/workspace/b'],
          accessMode: 'write',
          maxFileSizeBytes: 2048,
          allowNetwork: false,
        },
        ovnfsAvailable: false,
        worktreeAvailable: false,
      }),
    );
  });

  it('准备成功后展示结果 JSON', async () => {
    /** 准备工作区调用 */
    const run = jest.fn(async () => ({
      ok: true as const,
      data: createResult({ taskId: 'task-9', workspaceRoot: '/workspace/task-9' }),
    }));
    renderCard(createState({ run }));

    fillRequired('task-9', '/workspace/main');
    fireEvent.click(screen.getByRole('button', { name: '准备任务' }));

    expect(await screen.findByText('任务工作区已准备')).toBeInTheDocument();
    expect(screen.getByText(/"workspaceRoot": "\/workspace\/task-9"/)).toBeInTheDocument();
  });
});

describe('SettingsPhase7OvnfsPrepareCard 异常与重置', () => {
  it('准备请求期间展示准备中并禁用操作', () => {
    /** 挂起不结算的准备请求 */
    const run = jest.fn(() => new Promise<never>(() => {}));
    renderCard(createState({ run }));

    fillRequired();
    fireEvent.click(screen.getByRole('button', { name: '准备任务' }));

    expect(screen.getByText('准备中...')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '准备任务' })).toBeDisabled();
    expect(screen.getByRole('button', { name: '重置' })).toBeDisabled();
  });

  it('RPC 失败时展示错误告警', () => {
    renderCard(
      createState({
        data: null,
        result: null,
        error: { ok: false, code: 'domain-error', error: '后端不可用' },
      }),
    );
    expect(screen.getByRole('alert')).toHaveTextContent('准备失败：后端不可用');
  });

  it('重置清空输入并恢复默认开关', () => {
    renderCard(createState());

    fillRequired();
    fireEvent.click(screen.getByRole('switch', { name: '启用 OVNFS' }));
    fireEvent.click(screen.getByRole('button', { name: '重置' }));

    expect(screen.getByLabelText('任务 ID')).toHaveValue('');
    expect(screen.getByLabelText('主工作区根目录')).toHaveValue('');
    expect(screen.getByRole('switch', { name: '启用 OVNFS' })).toHaveAttribute(
      'aria-checked',
      'false',
    );
    expect(screen.getByRole('button', { name: '准备任务' })).toBeDisabled();
  });
});
