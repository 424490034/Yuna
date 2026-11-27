/**
 * @jest-environment node
 */
// info 数据面选择器测试：默认 legacy、host 资格、内置与未信任排除、失败回退
import {
  clearDataPlaneDecision,
  getMcpDataPlaneMode,
  isHostEligible,
  markHostFailure,
  resetDataPlaneDecisions,
  resolveDataPlaneDecision,
  setMcpDataPlaneMode,
} from '../decision';
import type { McpServerConfig } from '../../types';

// info 构造 server 配置
function makeConfig(overrides: Partial<McpServerConfig> = {}): McpServerConfig {
  return {
    id: 'srv',
    name: 'srv',
    transport: 'stdio',
    command: 'node',
    args: [],
    env: {},
    autoStart: true,
    autoApproveTools: [],
    disabledTools: [],
    disabledAutoApproveTools: [],
    isTrusted: true,
    sortOrder: 0,
    isActive: true,
    shareWithOpenclaw: false,
    createdAt: 0,
    updatedAt: 0,
    ...overrides,
  };
}

afterEach(() => {
  setMcpDataPlaneMode(undefined);
  resetDataPlaneDecisions();
});

describe('数据面模式与资格', () => {
  it('默认 legacy', () => {
    expect(getMcpDataPlaneMode()).toBe('legacy');
  });

  it('显式 auto 下合格 stdio 走 host', () => {
    setMcpDataPlaneMode('auto');
    expect(resolveDataPlaneDecision(makeConfig()).target).toBe('host');
  });

  it('未信任 stdio / 内置 / inMemory 不具 host 资格', () => {
    expect(isHostEligible(makeConfig({ isTrusted: false })).eligible).toBe(false);
    expect(isHostEligible(makeConfig({ isBuiltin: true, builtinId: 'b' })).eligible).toBe(false);
    expect(isHostEligible(makeConfig({ transport: 'inMemory' })).eligible).toBe(false);
  });

  it('远程 server 具备 host 资格（无 baseUrl 除外）', () => {
    expect(isHostEligible(makeConfig({ transport: 'streamableHttp', baseUrl: 'http://127.0.0.1/x' })).eligible).toBe(
      true,
    );
    expect(isHostEligible(makeConfig({ transport: 'streamableHttp' })).eligible).toBe(false);
  });
});

describe('失败回退', () => {
  it('host 失败后该 server 固定回退 legacy，可单独清除', () => {
    setMcpDataPlaneMode('auto');
    const config = makeConfig();
    expect(resolveDataPlaneDecision(config).target).toBe('host');
    markHostFailure(config.id, 'boom');
    expect(resolveDataPlaneDecision(config).target).toBe('legacy');
    clearDataPlaneDecision(config.id);
    expect(resolveDataPlaneDecision(config).target).toBe('host');
  });
});
