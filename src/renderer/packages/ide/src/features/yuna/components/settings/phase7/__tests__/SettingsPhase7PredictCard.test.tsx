/**
 * SettingsPhase7PredictCard.test — 七期本地预测卡契约测试。
 *
 * 覆盖：Hook 调用参数、未启用提示、启动/停止负载与状态刷新、运行态展示、
 *      加载态、进行中文案与 RPC 错误告警。
 */

import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import {
  DEFAULT_PHASE7_CAPABILITY_SETTINGS,
  type Phase7CapabilitySettings,
} from '../../../../../../../../agent-chat/src/vendor/shared/ide/capabilityPhase7Settings';
import type { UsePhase7RuntimeState } from '../../../../../../../../agent-chat/src/hooks/usePhase7Runtime';
import { SettingsPhase7PredictCard } from '../../../../../../../../agent-chat/src/components/settings/phase7/SettingsPhase7PredictCard';

/** Hook 替身 */
const mockUsePhase7Runtime = jest.fn();

jest.mock('../../../../../../../../agent-chat/src/hooks/usePhase7Runtime', () => ({
  usePhase7Runtime: (options: unknown) => mockUsePhase7Runtime(options),
}));

/** 预测状态测试数据 */
interface PredictStatusFixture {
  /** 是否运行中 */
  running: boolean;
  /** 运行模式 */
  mode: 'stopped' | 'local' | 'daemon';
  /** 设置是否启用 */
  enabled: boolean;
  /** 是否仅本地执行 */
  localOnly: boolean;
  /** 生效引擎 */
  method: string;
  /** 守护端点 */
  endpoint: string | null;
  /** 守护进程号 */
  pid: number | null;
  /** 当前连接数 */
  connections: number;
  /** 运行时长毫秒 */
  uptimeMs: number;
  /** 预测统计 */
  stats: Record<string, unknown>;
  /** 历史状态 */
  history: Record<string, unknown>;
}

/** 构造预测状态 */
function createStatus(
  overrides: Partial<PredictStatusFixture> = {},
): PredictStatusFixture {
  return {
    running: false,
    mode: 'stopped',
    enabled: true,
    localOnly: true,
    method: 'ngram',
    endpoint: null,
    pid: null,
    connections: 0,
    uptimeMs: 0,
    stats: {},
    history: {},
    ...overrides,
  };
}

/** 构造 Hook 返回值 */
function createState(
  overrides: Partial<UsePhase7RuntimeState<PredictStatusFixture>> = {},
): UsePhase7RuntimeState<PredictStatusFixture> {
  /** 默认停止状态 */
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

/** 构造七期设置 */
function createSettings(
  enabled: boolean,
  engine: Phase7CapabilitySettings['predict']['engine'] = 'auto',
): Phase7CapabilitySettings {
  return {
    ...DEFAULT_PHASE7_CAPABILITY_SETTINGS,
    predict: { enabled, engine },
  };
}

/** 渲染卡片并注入 Hook 状态 */
function renderCard(
  state: UsePhase7RuntimeState<PredictStatusFixture>,
  enabled = true,
  engine: Phase7CapabilitySettings['predict']['engine'] = 'auto',
) {
  mockUsePhase7Runtime.mockReturnValue(state);
  return render(<SettingsPhase7PredictCard settings={createSettings(enabled, engine)} />);
}

beforeEach(() => {
  mockUsePhase7Runtime.mockReset();
});

describe('SettingsPhase7PredictCard 基础状态', () => {
  it('按 predict/status/auto 调用 Hook，未启用时提示并禁用启动', () => {
    renderCard(createState(), false);
    expect(mockUsePhase7Runtime).toHaveBeenCalledWith({
      domain: 'predict',
      action: 'status',
      auto: true,
    });
    expect(screen.getByText('本地预测')).toBeInTheDocument();
    expect(screen.getByText('预测未启用，请先在设置中开启。')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '启动' })).toBeDisabled();
  });

  it('加载中禁用全部操作并展示停止态', () => {
    renderCard(createState({ loading: true }));
    expect(screen.getByRole('button', { name: '启动' })).toBeDisabled();
    expect(screen.getByRole('button', { name: '停止' })).toBeDisabled();
    expect(screen.getByRole('button', { name: '刷新' })).toBeDisabled();
    expect(screen.getByText('已停止')).toBeInTheDocument();
  });

  it('RPC 失败时展示错误告警', () => {
    renderCard(
      createState({
        data: null,
        result: null,
        error: { ok: false, code: 'domain-error', error: '服务不可用' },
      }),
    );
    expect(screen.getByRole('alert')).toHaveTextContent('预测操作失败：服务不可用');
  });
});

describe('SettingsPhase7PredictCard 运行态展示', () => {
  it('渲染运行模式、引擎、仅本地、运行时长、连接数与统计', () => {
    renderCard(
      createState({
        data: createStatus({
          running: true,
          mode: 'local',
          method: 'ngram',
          localOnly: true,
          connections: 2,
          uptimeMs: 65_000,
          stats: { accepted: 3, rejected: 1 },
        }),
      }),
    );
    expect(screen.getByText('本地进程')).toBeInTheDocument();
    expect(screen.getByText('ngram')).toBeInTheDocument();
    expect(screen.getByText('是')).toBeInTheDocument();
    expect(screen.getByText('1 分 5 秒')).toBeInTheDocument();
    expect(screen.getByText('2')).toBeInTheDocument();
    expect(screen.getByText(/"accepted": 3/)).toBeInTheDocument();
  });

  it('运行中禁用启动并启用停止', () => {
    renderCard(createState({ data: createStatus({ running: true, mode: 'local' }) }));
    expect(screen.getByRole('button', { name: '启动' })).toBeDisabled();
    expect(screen.getByRole('button', { name: '停止' })).toBeEnabled();
    expect(screen.getByRole('button', { name: '刷新' })).toBeEnabled();
  });
});

describe('SettingsPhase7PredictCard 启动与停止', () => {
  it('启动携带 enabled 与设置引擎，随后刷新状态并提示已启动', async () => {
    /** 启动请求结果 */
    const started = createStatus({ running: true, mode: 'local' });
    /** 启动动作序列 */
    const run = jest
      .fn()
      .mockResolvedValueOnce({ ok: true as const, data: started })
      .mockResolvedValueOnce({ ok: true as const, data: started });
    renderCard(createState({ run }), true, 'ngram');

    fireEvent.click(screen.getByRole('button', { name: '启动' }));

    await waitFor(() =>
      expect(run).toHaveBeenNthCalledWith(1, 'start', {
        enabled: true,
        method: 'ngram',
      }),
    );
    await waitFor(() => expect(run).toHaveBeenNthCalledWith(2, 'status'));
    expect(await screen.findByText('预测服务已启动')).toBeInTheDocument();
  });

  it('启动请求期间展示启动中并禁用重复操作', () => {
    /** 挂起不结算的启动请求 */
    const run = jest.fn(async () => new Promise<never>(() => {}));
    renderCard(createState({ run }));

    fireEvent.click(screen.getByRole('button', { name: '启动' }));

    expect(screen.getByRole('button', { name: '启动中...' })).toBeDisabled();
    expect(screen.getByRole('button', { name: '刷新' })).toBeDisabled();
  });

  it('停止调用 stop，随后刷新状态并提示已停止', async () => {
    /** 停止后的状态 */
    const stopped = createStatus();
    /** 停止动作序列 */
    const run = jest
      .fn()
      .mockResolvedValueOnce({ ok: true as const, data: stopped })
      .mockResolvedValueOnce({ ok: true as const, data: stopped });
    renderCard(createState({ data: createStatus({ running: true }), run }));

    fireEvent.click(screen.getByRole('button', { name: '停止' }));

    await waitFor(() => expect(run).toHaveBeenNthCalledWith(1, 'stop'));
    await waitFor(() => expect(run).toHaveBeenNthCalledWith(2, 'status'));
    expect(await screen.findByText('预测服务已停止')).toBeInTheDocument();
  });
});
