// info LSP 能力域总开关门控测试：enabled=false 时 write/edit 直写不得触达内核
// info 上游内核包不在主仓依赖树内，故以虚拟模块替身观测调用面

jest.mock(
  '@oh-my-pi/pi-coding-agent/lsp/config',
  () => ({
    getConfig: jest.fn(),
    getServersForFile: jest.fn(),
  }),
  { virtual: true },
);

jest.mock(
  '@oh-my-pi/pi-coding-agent/lsp/diagnostics',
  () => ({
    formatContent: jest.fn(),
    getDiagnosticsForFile: jest.fn(),
    deferredDiagnosticsWaitMs: jest.fn(() => 5),
  }),
  { virtual: true },
);

jest.mock(
  '@oh-my-pi/pi-coding-agent/lsp/diagnostics-ledger',
  () => ({
    DiagnosticsLedger: jest.fn().mockImplementation(() => ({
      /** 去重替身：原样返回本次诊断 */
      reduce: jest.fn((_path: string, result: unknown) => result),
    })),
  }),
  { virtual: true },
);

jest.mock(
  '@oh-my-pi/pi-coding-agent/lsp/servers',
  () => ({
    syncFileContent: jest.fn(),
    notifyFileSaved: jest.fn(),
  }),
  { virtual: true },
);

import { createLspCapability, type YunaLspOverrides } from '../lspCapability';
import { isYunaLspEnabled } from '../../lspSettingsRuntime';

/** 内核配置替身 */
const configMod = jest.requireMock('@oh-my-pi/pi-coding-agent/lsp/config') as {
  getConfig: jest.Mock;
  getServersForFile: jest.Mock;
};

/** 内核诊断替身 */
const diagnosticsMod = jest.requireMock('@oh-my-pi/pi-coding-agent/lsp/diagnostics') as {
  formatContent: jest.Mock;
  getDiagnosticsForFile: jest.Mock;
  deferredDiagnosticsWaitMs: jest.Mock;
};

/** 内核直写替身 */
const serversMod = jest.requireMock('@oh-my-pi/pi-coding-agent/lsp/servers') as {
  syncFileContent: jest.Mock;
  notifyFileSaved: jest.Mock;
};

/** 诊断账本替身（构造器可注入折叠结果） */
const ledgerMod = jest.requireMock('@oh-my-pi/pi-coding-agent/lsp/diagnostics-ledger') as {
  DiagnosticsLedger: jest.Mock;
};

/** 创建能力域（overrides 由宿主注入，模拟 worker 环境变量解析结果） */
function createCapability(overrides: YunaLspOverrides | undefined): {
  capability: ReturnType<typeof createLspCapability>;
  sent: unknown[];
} {
  const sent: unknown[] = [];
  const capability = createLspCapability({
    send: (frame) => sent.push(frame),
    getOverrides: () => overrides,
  });
  return { capability, sent };
}

/** 让延迟微任务与后台通道完成一轮 */
function flushAsync(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 20));
}

/** 配置为存在可用服务器与可采集诊断 */
function arrangeAvailableServer(): void {
  configMod.getConfig.mockReturnValue({});
  configMod.getServersForFile.mockReturnValue([{ name: 'ts' }]);
  serversMod.syncFileContent.mockResolvedValue(undefined);
  serversMod.notifyFileSaved.mockResolvedValue(undefined);
  diagnosticsMod.formatContent.mockResolvedValue({
    unsupported: false,
    failed: false,
    content: 'const a = 1;\n',
  });
  diagnosticsMod.getDiagnosticsForFile.mockResolvedValue({
    server: 'ts',
    messages: ['a.ts:1:1 error'],
    summary: '1 error(s)',
    errored: false,
  });
}

beforeEach(() => {
  jest.clearAllMocks();
});

// info 唯一判定口径：仅显式 false 视为关闭
describe('isYunaLspEnabled', () => {
  it('未配置与 true 视为启用', () => {
    expect(isYunaLspEnabled(undefined)).toBe(true);
    expect(isYunaLspEnabled({})).toBe(true);
    expect(isYunaLspEnabled({ enabled: true })).toBe(true);
  });

  it('显式 false 视为关闭', () => {
    expect(isYunaLspEnabled({ enabled: false })).toBe(false);
  });
});

// info enabled=false：直写、格式化、诊断全部短路
describe('lsp.enabled=false 门控', () => {
  it('handleSync 短路：不读配置、不直写、不格式化、不采集', async () => {
    const { capability } = createCapability({
      enabled: false,
      formatOnWrite: true,
      diagnosticsOnWrite: true,
    });
    const outcome = await capability.handleSync('D:/w', 'D:/w/a.ts', 'const a=1', 'write', 's1', true);
    expect(outcome).toBeNull();
    expect(configMod.getConfig).not.toHaveBeenCalled();
    expect(configMod.getServersForFile).not.toHaveBeenCalled();
    expect(serversMod.syncFileContent).not.toHaveBeenCalled();
    expect(diagnosticsMod.formatContent).not.toHaveBeenCalled();
    expect(diagnosticsMod.getDiagnosticsForFile).not.toHaveBeenCalled();
  });

  it('handleSyncWithDeferral 短路：延迟通道也不启动', async () => {
    const { capability, sent } = createCapability({
      enabled: false,
      diagnosticsOnWrite: true,
    });
    const outcome = await capability.handleSyncWithDeferral(
      'D:/w',
      'D:/w/a.ts',
      'const a=1',
      's1',
      'write',
      true,
    );
    expect(outcome).toBeNull();
    await flushAsync();
    expect(configMod.getConfig).not.toHaveBeenCalled();
    expect(diagnosticsMod.getDiagnosticsForFile).not.toHaveBeenCalled();
    expect(sent).toHaveLength(0);
  });

  it('handleSave 短路：不发 didSave', async () => {
    const { capability } = createCapability({ enabled: false });
    await capability.handleSave('D:/w', 'D:/w/a.ts');
    expect(configMod.getConfig).not.toHaveBeenCalled();
    expect(serversMod.notifyFileSaved).not.toHaveBeenCalled();
  });

  it('emitDeferredDiagnostics 短路：不回推延迟诊断', () => {
    const disabled = createCapability({ enabled: false });
    disabled.capability.emitDeferredDiagnostics({ sessionKey: 's1', entry: { path: 'a.ts' } });
    expect(disabled.sent).toHaveLength(0);

    const enabled = createCapability({ enabled: true });
    enabled.capability.emitDeferredDiagnostics({ sessionKey: 's1', entry: { path: 'a.ts' } });
    expect(enabled.sent).toHaveLength(1);
  });

  it('edit 档同样短路', async () => {
    const { capability } = createCapability({ enabled: false, diagnosticsOnEdit: true });
    const outcome = await capability.handleSync('D:/w', 'D:/w/a.ts', 'const a=1', 'edit', 's1', true);
    expect(outcome).toBeNull();
    expect(configMod.getConfig).not.toHaveBeenCalled();
  });
});

// info enabled 缺省/true：直写、格式化、诊断行为保持不变
describe('lsp.enabled 缺省时行为不变', () => {
  it('直写并回诊断', async () => {
    arrangeAvailableServer();
    const { capability } = createCapability({ diagnosticsDeduplicate: false });
    const outcome = await capability.handleSync('D:/w', 'D:/w/a.ts', 'const a=1', 'write', 's1', true);
    expect(configMod.getConfig).toHaveBeenCalledTimes(1);
    expect(serversMod.syncFileContent).toHaveBeenCalledTimes(1);
    expect(serversMod.notifyFileSaved).toHaveBeenCalledTimes(1);
    expect(outcome).toEqual({
      formatted: false,
      diagnostics: {
        server: 'ts',
        messages: ['a.ts:1:1 error'],
        summary: '1 error(s)',
        errored: false,
      },
    });
  });

  it('formatOnWrite 生效并返回格式化全文', async () => {
    arrangeAvailableServer();
    const { capability } = createCapability({
      enabled: true,
      formatOnWrite: true,
      diagnosticsDeduplicate: false,
    });
    const outcome = await capability.handleSync('D:/w', 'D:/w/a.ts', 'const a=1', 'write', 's1', true);
    expect(diagnosticsMod.formatContent).toHaveBeenCalledTimes(1);
    expect(serversMod.syncFileContent).toHaveBeenCalledTimes(2);
    expect(outcome).toEqual({
      formatted: true,
      finalContent: 'const a = 1;\n',
      diagnostics: null,
    });
  });

  it('diagnosticsOnWrite=false 时仅直写不采集', async () => {
    arrangeAvailableServer();
    const { capability } = createCapability({ diagnosticsOnWrite: false });
    const outcome = await capability.handleSync('D:/w', 'D:/w/a.ts', 'const a=1', 'write', 's1', true);
    expect(serversMod.syncFileContent).toHaveBeenCalledTimes(1);
    expect(diagnosticsMod.getDiagnosticsForFile).not.toHaveBeenCalled();
    expect(outcome).toEqual({ formatted: false, diagnostics: null });
  });

  it('去重开启时走诊断账本，折叠为空则不回注', async () => {
    arrangeAvailableServer();
    // info 账本折叠为「无新增」：模拟同一诊断在上一轮已回注
    ledgerMod.DiagnosticsLedger.mockImplementationOnce(() => ({
      reduce: jest.fn(() => ({ server: 'ts', messages: [], summary: 'OK', errored: false })),
    }));
    const { capability } = createCapability({});
    const outcome = await capability.handleSync('D:/w', 'D:/w/a.ts', 'const a=1', 'write', 's1', true);
    expect(ledgerMod.DiagnosticsLedger).toHaveBeenCalledTimes(1);
    expect(outcome).toEqual({ formatted: false, diagnostics: null });
  });
});
