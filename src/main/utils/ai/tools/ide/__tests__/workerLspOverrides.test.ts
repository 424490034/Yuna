// info IDE worker LSP overrides 下发形状测试：环境变量契约必须是扁平 yuna 形态
// info worker 侧按扁平字段读取（enabled/formatOnWrite 等），点分键会在解析后全部落空

jest.mock('../../../../aiRuntime/ide/settings/lspSettings', () => ({
  resolveYunaLspSettings: jest.fn(),
}));

import { buildWorkerEnv } from '../clientTypes';
import { resolveWorkerLspOverrides } from '../IdeToolWorkerClient';
import { resolveYunaLspSettings } from '../../../../aiRuntime/ide/settings/lspSettings';

/** yuna lsp 设置读取替身 */
const mockedResolve = resolveYunaLspSettings as jest.Mock;

beforeEach(() => {
  jest.clearAllMocks();
});

// info 下发形状：扁平字段，供 worker 直接读取 enabled 门控
describe('resolveWorkerLspOverrides', () => {
  it('输出扁平 overrides（不含点分键）', () => {
    mockedResolve.mockReturnValue({
      enabled: false,
      lazy: true,
      shared: true,
      formatOnWrite: true,
      diagnosticsOnWrite: true,
      diagnosticsOnEdit: false,
      diagnosticsDeduplicate: true,
      requestTimeout: 30,
      servers: {},
    });
    expect(resolveWorkerLspOverrides()).toEqual({
      enabled: false,
      lazy: true,
      shared: true,
      formatOnWrite: true,
      diagnosticsOnWrite: true,
      diagnosticsOnEdit: false,
      diagnosticsDeduplicate: true,
      requestTimeout: 30,
    });
  });

  it('经 env 序列化后 worker 可直接读到 enabled', () => {
    mockedResolve.mockReturnValue({
      enabled: false,
      lazy: true,
      shared: true,
      formatOnWrite: false,
      diagnosticsOnWrite: true,
      diagnosticsOnEdit: false,
      diagnosticsDeduplicate: true,
      requestTimeout: 10,
      servers: {},
    });
    const env = buildWorkerEnv(resolveWorkerLspOverrides());
    const raw = env.YUNA_LSP_OVERRIDES;
    expect(typeof raw).toBe('string');
    const parsed = JSON.parse(raw ?? '{}') as Record<string, unknown>;
    expect(parsed.enabled).toBe(false);
    expect(parsed['lsp.enabled']).toBeUndefined();
  });

  it('用户数据目录按参数透传为 worker env', () => {
    const env = buildWorkerEnv(undefined, 'D:/user-data');
    expect(env.YUNA_USER_DATA_DIR).toBe('D:/user-data');
  });
});
