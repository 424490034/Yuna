// info 诊断服务测试：busy 互斥 / 取消 / 修复三重防护（runId 绑定 / TTL / 修复前后复探）/ 报告回写

import { DoctorService } from '../service';
import type { DoctorCheckId } from '../../../../../shared/types/doctor';

// info electron app.getVersion 由主进程使用，测试环境打桩
jest.mock('electron', () => ({ app: { getVersion: () => '9.9.9-test' } }));

// info 检查行为测试钩子（jest.mock 工厂提升，故以 mock 前缀声明）
const mockRuns = {
  'runtime-managed-tools': jest.fn(),
  'runtime-claude-login': jest.fn(),
  'runtime-node-version': jest.fn(),
  'runtime-dependencies': jest.fn(),
  'runtime-models-available': jest.fn(),
  'runtime-skills-health': jest.fn(),
  'lsp-servers-health': jest.fn(),
  'opencode-boot-health': jest.fn(),
  'mcp-servers-connected': jest.fn(),
  'install-update-available': jest.fn(),
  'storage-disk-space': jest.fn(),
  'network-online': jest.fn(),
  'logs-recent-findings': jest.fn(),
} as Record<DoctorCheckId, jest.Mock>;

// info 修复处理器测试钩子（键：checkId:fixId）
const mockFixes = {
  'opencode-boot-health:cleanup-legacy-plugins': jest.fn(),
  'mcp-servers-connected:restart': jest.fn(),
} as Record<string, jest.Mock>;

jest.mock('../registry', () => ({
  doctorCheckRegistry: {
    'runtime-managed-tools': {
      id: 'runtime-managed-tools',
      run: (...args: unknown[]) => mockRuns['runtime-managed-tools'](...args),
      fixes: {},
    },
    'runtime-claude-login': {
      id: 'runtime-claude-login',
      run: (...args: unknown[]) => mockRuns['runtime-claude-login'](...args),
      fixes: {},
    },
    'runtime-node-version': {
      id: 'runtime-node-version',
      run: (...args: unknown[]) => mockRuns['runtime-node-version'](...args),
      fixes: {},
    },
    'runtime-dependencies': {
      id: 'runtime-dependencies',
      run: (...args: unknown[]) => mockRuns['runtime-dependencies'](...args),
      fixes: {},
    },
    'runtime-models-available': {
      id: 'runtime-models-available',
      run: (...args: unknown[]) => mockRuns['runtime-models-available'](...args),
      fixes: {},
    },
    'runtime-skills-health': {
      id: 'runtime-skills-health',
      run: (...args: unknown[]) => mockRuns['runtime-skills-health'](...args),
      fixes: {},
    },
    'lsp-servers-health': {
      id: 'lsp-servers-health',
      run: (...args: unknown[]) => mockRuns['lsp-servers-health'](...args),
      fixes: {},
    },
    'opencode-boot-health': {
      id: 'opencode-boot-health',
      run: (...args: unknown[]) => mockRuns['opencode-boot-health'](...args),
      fixes: {
        'cleanup-legacy-plugins': (...args: unknown[]) =>
          mockFixes['opencode-boot-health:cleanup-legacy-plugins'](...args),
      },
    },
    'mcp-servers-connected': {
      id: 'mcp-servers-connected',
      run: (...args: unknown[]) => mockRuns['mcp-servers-connected'](...args),
      fixes: { restart: (...args: unknown[]) => mockFixes['mcp-servers-connected:restart'](...args) },
    },
    'install-update-available': {
      id: 'install-update-available',
      run: (...args: unknown[]) => mockRuns['install-update-available'](...args),
      fixes: {},
    },
    'storage-disk-space': {
      id: 'storage-disk-space',
      run: (...args: unknown[]) => mockRuns['storage-disk-space'](...args),
      fixes: {},
    },
    'network-online': {
      id: 'network-online',
      run: (...args: unknown[]) => mockRuns['network-online'](...args),
      fixes: {},
    },
    'logs-recent-findings': {
      id: 'logs-recent-findings',
      run: (...args: unknown[]) => mockRuns['logs-recent-findings'](...args),
      fixes: {},
    },
  },
}));

// info 全部检查返回 pass 结论
function mockAllPass(): void {
  for (const run of Object.values(mockRuns)) run.mockResolvedValue({ status: 'pass' });
}

// info opencode 检查返回带修复动作的 warn 结论
function mockOpencodeWarnWithFix(): void {
  mockRuns['opencode-boot-health'].mockResolvedValue({
    status: 'warn',
    attribution: 'user-fixable',
    detail: { variant: 'legacy-plugins', params: { pluginCount: 2 } },
    actions: [{ kind: 'fix', fixId: 'cleanup-legacy-plugins' }],
  });
}

describe('DoctorService', () => {
  let service: DoctorService;

  beforeEach(() => {
    jest.clearAllMocks();
    mockAllPass();
    service = new DoctorService();
  });

  it('run 完成：报告含全部检查、汇总计数与基础信息', async () => {
    const result = await service.run();
    expect(result.status).toBe('completed');
    if (result.status !== 'completed') return;
    expect(result.report.results).toHaveLength(13);
    expect(result.report.summary.pass).toBe(13);
    expect(result.report.basics.version).toBe('9.9.9-test');
    expect(Date.parse(result.report.expiresAt)).toBeGreaterThan(Date.now());
    expect(service.getState().status).toBe('completed');
  });

  it('运行中重复调用返回 busy，取消后落 canceled 终态', async () => {
    let release!: (value: { status: string }) => void;
    mockRuns['opencode-boot-health'].mockReturnValue(
      new Promise<{ status: string }>((resolve) => {
        release = resolve;
      }),
    );
    const first = service.run();
    const busy = await service.run();
    expect(busy.status).toBe('busy');
    expect(mockRuns['runtime-managed-tools']).toHaveBeenCalledTimes(1);
    if (busy.status !== 'busy') return;
    expect(await service.cancel(busy.runId)).toEqual({ status: 'canceled' });
    release({ status: 'pass' });
    expect(await first).toMatchObject({ status: 'canceled' });
    expect(service.getState()).toMatchObject({ status: 'canceled' });
  });

  it('fix 在无档案时拒绝（run_superseded）', async () => {
    const result = await service.fix({ runId: 'ghost', checkId: 'opencode-boot-health', fixId: 'cleanup-legacy-plugins' });
    expect(result).toEqual({ status: 'stale', reason: 'run_superseded' });
  });

  it('fix 在结论未提供该修复时拒绝（finding_changed）', async () => {
    const run = await service.run();
    if (run.status !== 'completed') throw new Error('run should complete');
    const result = await service.fix({
      runId: run.report.runId,
      checkId: 'opencode-boot-health',
      fixId: 'cleanup-legacy-plugins',
    });
    expect(result).toMatchObject({ status: 'stale', reason: 'finding_changed' });
    expect(mockFixes['opencode-boot-health:cleanup-legacy-plugins']).not.toHaveBeenCalled();
  });

  it('fix 过期报告拒绝（report_expired）', async () => {
    const run = await service.run();
    if (run.status !== 'completed') throw new Error('run should complete');
    mockOpencodeWarnWithFix();
    // info 将当前时间快进到报告 TTL 之后
    const realNow = Date.now;
    const spy = jest.spyOn(Date, 'now').mockReturnValue(realNow() + 11 * 60 * 1000);
    try {
      const result = await service.fix({
        runId: run.report.runId,
        checkId: 'opencode-boot-health',
        fixId: 'cleanup-legacy-plugins',
      });
      expect(result).toEqual({ status: 'stale', reason: 'report_expired' });
    } finally {
      spy.mockRestore();
    }
  });

  it('fix 成功：调用处理器、修复后复探回写报告', async () => {
    mockOpencodeWarnWithFix();
    const run = await service.run();
    if (run.status !== 'completed') throw new Error('run should complete');
    // info 修复处理器执行期间磁盘状态变化：后续复探转为 pass
    mockFixes['opencode-boot-health:cleanup-legacy-plugins'].mockImplementation(async () => {
      mockRuns['opencode-boot-health'].mockResolvedValue({ status: 'pass' });
      return { status: 'fixed' };
    });
    const result = await service.fix({
      runId: run.report.runId,
      checkId: 'opencode-boot-health',
      fixId: 'cleanup-legacy-plugins',
    });
    expect(mockFixes['opencode-boot-health:cleanup-legacy-plugins']).toHaveBeenCalledTimes(1);
    expect(result.status).toBe('fixed');
    if (result.status !== 'fixed') return;
    expect(result.result).toMatchObject({ id: 'opencode-boot-health', status: 'pass' });
    // info 报告已回写：opencode 检查结论更新为 pass
    const state = service.getState();
    if (state.status !== 'completed') throw new Error('state should be completed');
    const opencode = state.report.results.find((item) => item.id === 'opencode-boot-health');
    expect(opencode?.status).toBe('pass');
    expect(state.report.summary.pass).toBe(13);
  });

  it('定向修复：target 透传处理器，结论变化时按新结论回写', async () => {
    // info 一个 server 异常，修复动作携带独立 target
    mockRuns['mcp-servers-connected'].mockResolvedValue({
      status: 'warn',
      attribution: 'user-fixable',
      detail: { variant: 'server_errors', params: { count: 1 } },
      actions: [{ kind: 'fix', fixId: 'restart', target: 'server-a' }],
    });
    const run = await service.run();
    if (run.status !== 'completed') throw new Error('run should complete');
    // info 断言 target 透传，且修复后复探转为 pass
    mockFixes['mcp-servers-connected:restart'].mockImplementation(async (ctx: { target?: string }) => {
      expect(ctx.target).toBe('server-a');
      mockRuns['mcp-servers-connected'].mockResolvedValue({ status: 'pass' });
      return { status: 'fixed' };
    });
    const result = await service.fix({
      runId: run.report.runId,
      checkId: 'mcp-servers-connected',
      fixId: 'restart',
      target: 'server-a',
    });
    expect(result.status).toBe('fixed');
  });

  it('fix 拒绝白名单外的修复组合（fix_not_allowed）', async () => {
    mockOpencodeWarnWithFix();
    const run = await service.run();
    if (run.status !== 'completed') throw new Error('run should complete');
    const result = await service.fix({
      runId: run.report.runId,
      checkId: 'mcp-servers-connected',
      fixId: 'cleanup-legacy-plugins',
    });
    expect(result).toEqual({ status: 'stale', reason: 'fix_not_allowed' });
    expect(mockFixes['opencode-boot-health:cleanup-legacy-plugins']).not.toHaveBeenCalled();
  });

  it('fix 成功后重复调用按结论已变化拒绝（幂等）', async () => {
    mockOpencodeWarnWithFix();
    const run = await service.run();
    if (run.status !== 'completed') throw new Error('run should complete');
    mockFixes['opencode-boot-health:cleanup-legacy-plugins'].mockImplementation(async () => {
      mockRuns['opencode-boot-health'].mockResolvedValue({ status: 'pass' });
      return { status: 'fixed' };
    });
    const first = await service.fix({
      runId: run.report.runId,
      checkId: 'opencode-boot-health',
      fixId: 'cleanup-legacy-plugins',
    });
    expect(first.status).toBe('fixed');
    const second = await service.fix({
      runId: run.report.runId,
      checkId: 'opencode-boot-health',
      fixId: 'cleanup-legacy-plugins',
    });
    expect(second).toMatchObject({ status: 'stale' });
    expect(mockFixes['opencode-boot-health:cleanup-legacy-plugins']).toHaveBeenCalledTimes(1);
  });

  it('fix 执行失败：透传 failed 与失败原因', async () => {
    mockOpencodeWarnWithFix();
    const run = await service.run();
    if (run.status !== 'completed') throw new Error('run should complete');
    mockFixes['opencode-boot-health:cleanup-legacy-plugins'].mockRejectedValue(new Error('磁盘不可写'));
    const result = await service.fix({
      runId: run.report.runId,
      checkId: 'opencode-boot-health',
      fixId: 'cleanup-legacy-plugins',
    });
    expect(result).toMatchObject({ status: 'failed', message: '磁盘不可写' });
  });

  it('quick 档与 live 档均执行全部快扫检查', async () => {
    await service.run('quick');
    expect(mockRuns['runtime-managed-tools']).toHaveBeenCalledTimes(1);
    const second = new DoctorService();
    await second.run('live');
    expect(mockRuns['runtime-managed-tools']).toHaveBeenCalledTimes(2);
  });
});
