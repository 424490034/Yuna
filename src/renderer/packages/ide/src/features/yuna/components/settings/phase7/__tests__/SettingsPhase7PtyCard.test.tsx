/**
 * SettingsPhase7PtyCard.test — PTY 终端卡片契约测试。
 *
 * 覆盖：空态与加载、启动载荷、写入载荷、输出读取、尺寸调整、停止、禁用校验与错误提示。
 */

import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import type { UsePhase7RuntimeState } from '../../../../../../../../agent-chat/src/hooks/usePhase7Runtime';
import { SettingsPhase7PtyCard } from '../../../../../../../../agent-chat/src/components/settings/phase7/SettingsPhase7PtyCard';

/** Hook 替身 */
const mockUsePhase7Runtime = jest.fn();

jest.mock('../../../../../../../../agent-chat/src/hooks/usePhase7Runtime', () => ({
  usePhase7Runtime: (options: unknown) => mockUsePhase7Runtime(options),
}));

/** 会话测试数据 */
interface PtySessionFixture {
  /** 会话标识 */
  sessionId: string;
  /** 提供方标识 */
  providerId: string;
  /** 会话状态 */
  status: string;
  /** 列数 */
  cols: number;
  /** 行数 */
  rows: number;
  /** 进程号 */
  pid: number;
  /** 归属标识 */
  ownerId: string;
}

/** 运行时载荷测试数据 */
interface PtyPayloadFixture {
  /** 动作名 */
  action?: string;
  /** 会话列表 */
  sessions?: PtySessionFixture[];
  /** 会话快照 */
  session?: PtySessionFixture;
  /** 输出文本 */
  output?: string;
}

/** 构造会话 */
function createSession(overrides: Partial<PtySessionFixture> = {}): PtySessionFixture {
  return {
    sessionId: 'session-1',
    providerId: 'powershell',
    status: 'running',
    cols: 80,
    rows: 24,
    pid: 4321,
    ownerId: 'phase7-ui',
    ...overrides,
  };
}

/** 构造 Hook 返回值 */
function createState(
  overrides: Partial<UsePhase7RuntimeState<PtyPayloadFixture>> = {},
): UsePhase7RuntimeState<PtyPayloadFixture> {
  /** 默认成功数据 */
  const data: PtyPayloadFixture = {};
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

/** 构造带会话列表的运行器 */
function createRun(output?: string) {
  return jest.fn(async (action?: string) => {
    if (action === 'ptyList') {
      return { ok: true as const, data: { action, sessions: [createSession()] } };
    }
    if (action === 'ptyOutput') {
      return { ok: true as const, data: { action, output: output ?? '' } };
    }
    return { ok: true as const, data: { action } };
  });
}

/** 渲染卡片并注入 Hook 状态 */
function renderCard(state: UsePhase7RuntimeState<PtyPayloadFixture>) {
  mockUsePhase7Runtime.mockReturnValue(state);
  return render(<SettingsPhase7PtyCard />);
}

/** 载入一个会话 */
async function loadSession(run: ReturnType<typeof createRun>) {
  fireEvent.click(screen.getByRole('button', { name: '刷新会话' }));
  await screen.findByRole('button', { name: 'session-1' });
  return run;
}

beforeEach(() => {
  mockUsePhase7Runtime.mockReset();
});

describe('SettingsPhase7PtyCard 基础展示', () => {
  it('按 launch 域调用 Hook 并展示标题、描述与空态', () => {
    renderCard(createState());
    expect(mockUsePhase7Runtime).toHaveBeenCalledWith({ domain: 'launch' });
    expect(screen.getByText('PTY 终端')).toBeInTheDocument();
    expect(
      screen.getByText('启动受控 PTY 会话，支持读写、调整尺寸、读取输出与停止。'),
    ).toBeInTheDocument();
    expect(screen.getByText('暂无 PTY 会话')).toBeInTheDocument();
  });

  it('加载中展示执行中并禁用全部动作', () => {
    renderCard(createState({ loading: true }));
    expect(screen.getByText('执行中...')).toBeInTheDocument();
    for (const name of ['启动会话', '刷新会话', '读取输出', '写入', '调整尺寸', '停止']) {
      expect(screen.getByRole('button', { name })).toBeDisabled();
    }
    expect(screen.queryByText('暂无 PTY 会话')).not.toBeInTheDocument();
  });

  it('RPC 失败展示错误告警', () => {
    renderCard(
      createState({
        error: { ok: false, code: 'domain-error', error: 'pty 不可用' },
      }),
    );
    expect(screen.getByRole('alert')).toHaveTextContent('执行失败：pty 不可用');
  });
});

describe('SettingsPhase7PtyCard 会话流程', () => {
  it('启动会话携带 enabled、owner 与会话标识后刷新列表', async () => {
    /** 运行替身 */
    const run = createRun();
    renderCard(createState({ run }));

    fireEvent.change(screen.getByLabelText('工作目录'), {
      target: { value: 'D:/workspace' },
    });
    fireEvent.change(screen.getByLabelText('允许根目录（每行一个）'), {
      target: { value: 'D:/workspace\nD:/cache' },
    });
    fireEvent.change(screen.getByLabelText('会话 ID（可选）'), {
      target: { value: 'session-9' },
    });
    fireEvent.click(screen.getByRole('button', { name: '启动会话' }));

    await waitFor(() =>
      expect(run).toHaveBeenCalledWith('ptyStart', {
        enabled: true,
        providerId: 'powershell',
        cwd: 'D:/workspace',
        allowedRoots: ['D:/workspace', 'D:/cache'],
        cols: 80,
        rows: 24,
        owner: 'phase7-ui',
        sessionId: 'session-9',
      }),
    );
    expect(run).toHaveBeenCalledWith('ptyList', { enabled: true, owner: 'phase7-ui' });
    expect(await screen.findByText('会话启动成功')).toBeInTheDocument();
  });

  it('渲染会话行并支持选中会话', async () => {
    /** 运行替身 */
    const run = createRun();
    renderCard(createState({ run }));
    await loadSession(run);

    expect(screen.getByText(/提供方：powershell · 状态：running/)).toBeInTheDocument();
    expect(
      screen.getByText(/列 80 · 行 24 · 进程 4321 · 归属 phase7-ui/),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'session-1' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
  });

  it('写入调用携带会话标识与写入内容', async () => {
    /** 运行替身 */
    const run = createRun();
    renderCard(createState({ run }));
    await loadSession(run);

    fireEvent.change(screen.getByLabelText('写入内容'), {
      target: { value: 'ls' },
    });
    fireEvent.click(screen.getByRole('button', { name: '写入' }));

    await waitFor(() =>
      expect(run).toHaveBeenCalledWith('ptyWrite', {
        enabled: true,
        owner: 'phase7-ui',
        sessionId: 'session-1',
        data: 'ls',
      }),
    );
    expect(await screen.findByText('写入成功')).toBeInTheDocument();
  });

  it('读取输出携带上限并渲染输出文本', async () => {
    /** 运行替身 */
    const run = createRun('hello pty output');
    renderCard(createState({ run }));
    await loadSession(run);

    fireEvent.click(screen.getByRole('button', { name: '读取输出' }));

    await waitFor(() =>
      expect(run).toHaveBeenCalledWith('ptyOutput', {
        enabled: true,
        owner: 'phase7-ui',
        sessionId: 'session-1',
        maxChars: 32768,
      }),
    );
    /** 输出文本节点 */
    const output = await screen.findByText('hello pty output');
    expect(output).toHaveClass('ref-agent-structured-value');
  });

  it('调整尺寸与停止均携带会话标识', async () => {
    /** 运行替身 */
    const run = createRun();
    renderCard(createState({ run }));
    await loadSession(run);

    fireEvent.change(screen.getByLabelText('列数'), { target: { value: '100' } });
    fireEvent.change(screen.getByLabelText('行数'), { target: { value: '30' } });
    fireEvent.click(screen.getByRole('button', { name: '调整尺寸' }));

    await waitFor(() =>
      expect(run).toHaveBeenCalledWith('ptyResize', {
        enabled: true,
        owner: 'phase7-ui',
        sessionId: 'session-1',
        cols: 100,
        rows: 30,
      }),
    );
    expect(await screen.findByText('尺寸调整成功')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '停止' }));

    await waitFor(() =>
      expect(run).toHaveBeenCalledWith('ptyStop', {
        enabled: true,
        owner: 'phase7-ui',
        sessionId: 'session-1',
      }),
    );
    expect(run.mock.calls.filter((call) => call[0] === 'ptyList')).toHaveLength(2);
    expect(await screen.findByText('会话已停止')).toBeInTheDocument();
  });
});

describe('SettingsPhase7PtyCard 校验', () => {
  it('缺少工作目录与根目录时禁用启动，缺少会话时禁用会话动作', () => {
    renderCard(createState());
    expect(screen.getByRole('button', { name: '启动会话' })).toBeDisabled();
    expect(screen.getByRole('button', { name: '读取输出' })).toBeDisabled();
    expect(screen.getByRole('button', { name: '写入' })).toBeDisabled();
    expect(screen.getByRole('button', { name: '调整尺寸' })).toBeDisabled();
    expect(screen.getByRole('button', { name: '停止' })).toBeDisabled();

    fireEvent.change(screen.getByLabelText('工作目录'), {
      target: { value: 'D:/workspace' },
    });
    fireEvent.change(screen.getByLabelText('允许根目录（每行一个）'), {
      target: { value: 'D:/workspace' },
    });
    expect(screen.getByRole('button', { name: '启动会话' })).toBeEnabled();
  });
});
