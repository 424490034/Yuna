// info 终端内启动编码 CLI 命令构建测试：托管/系统安装两分支的 env 注入与启动命令差异
// info 本套件运行于 win32，构建 PowerShell 命令串；macOS/Linux bash 分支在真机运行时覆盖

jest.mock('node:os', () => {
  const actual = jest.requireActual('node:os');
  return {
    ...actual,
    homedir: () => 'C:\\Users\\tester',
  };
});

jest.mock('../../../binary/binaryEnv', () => ({
  getMiseShimsDir: () => 'C:\\fake\\mise\\shims',
  getMiseBinDir: () => 'C:\\fake\\mise\\bin',
  // info 与真实实现一致：按分隔符拆分、去重（保序）后再合并
  dedupePathSegments: (path: string) =>
    [...new Set(path.split(';').filter(Boolean))].join(';'),
  getBinaryExecutionEnv: () => ({
    MISE_DATA_DIR: 'C:\\fake\\mise\\data',
    MISE_CONFIG_DIR: 'C:\\fake\\mise\\config',
    MISE_CACHE_DIR: 'C:\\fake\\mise\\cache',
    MISE_STATE_DIR: 'C:\\fake\\mise\\state',
    MISE_SHIMS_DIR: 'C:\\fake\\mise\\shims',
    MISE_YES: '1',
    MISE_NO_ANALYTICS: '1',
    MISE_EXPERIMENTAL: '1',
  }),
}));

jest.mock('../../../../../shared/data/presets/codeCliTools', () => ({
  CODE_CLI_TOOL_PRESET_MAP: {
    'claude-code': {
      id: 'claude-code',
      name: 'Claude Code',
      description: '',
      executable: 'claude',
      packageName: '@anthropic-ai/claude-code',
      install: 'npm',
      miseTool: 'npm:@anthropic-ai/claude-code',
      modelProtocol: 'anthropic-messages',
      launchKind: 'terminal',
    },
  },
}));

jest.mock('../../../nodeServer/server/ai/codeCli/runtime', () => ({
  buildLaunchEnv: jest.fn(),
  resolveToolProvider: jest.fn(),
  detectToolSource: jest.fn(),
  resolveProviderConfigBlock: jest.fn(),
}));

import { buildCodeCliTerminalOrder } from '../terminalSwitch';
import {
  buildLaunchEnv,
  resolveToolProvider,
  detectToolSource,
  resolveProviderConfigBlock,
} from '../../../nodeServer/server/ai/codeCli/runtime';

const mockBuildLaunchEnv = buildLaunchEnv as jest.Mock;
const mockResolveToolProvider = resolveToolProvider as jest.Mock;
const mockDetectToolSource = detectToolSource as jest.Mock;
const mockResolveProviderConfigBlock = resolveProviderConfigBlock as jest.Mock;

describe('buildCodeCliTerminalOrder（win32 PowerShell 分支）', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    // info 默认 provider 解析成功 + provider 凭据 env（含 Claude Code 平台开关）
    mockResolveToolProvider.mockResolvedValue({
      apiKey: 'sk-test',
      baseUrl: 'https://api.example.com',
      model: 'claude-sonnet',
      providerName: 'p1',
      apiProtocol: 'anthropic-messages',
    });
    mockBuildLaunchEnv.mockReturnValue({
      ANTHROPIC_AUTH_TOKEN: 'sk-test',
      DISABLE_AUTOUPDATER: '1',
    });
    // info 默认当前供应商无配置块（未配置启动副指令，命令不追加）
    mockResolveProviderConfigBlock.mockResolvedValue(null);
  });

  it('未知 preset 返回 null', async () => {
    const result = await buildCodeCliTerminalOrder('not-a-tool');
    expect(result).toBeNull();
  });

  it('托管安装：注入隔离 MISE_*、PATH 前置 shims、经 mise exec 启动', async () => {
    mockDetectToolSource.mockResolvedValue('managed');
    const result = await buildCodeCliTerminalOrder('claude-code');
    expect(result).not.toBeNull();
    // info env：含隔离 MISE_* + provider 凭据 + 显式 mise 日志级别
    expect(result!.env.MISE_DATA_DIR).toBe('C:\\fake\\mise\\data');
    expect(result!.env.ANTHROPIC_AUTH_TOKEN).toBe('sk-test');
    expect(result!.env.MISE_LOG_LEVEL).toBe('info');
    // info 完整 PATH：shims + mise bin + ambient
    expect(result!.env.PATH).toContain('C:\\fake\\mise\\shims');
    expect(result!.env.PATH).toContain('C:\\fake\\mise\\bin');
    // info 完整命令串：MISE 赋值 + PATH 前置 + mise.exe exec 启动
    expect(result!.order).toContain('MISE_DATA_DIR');
    expect(result!.order).toContain('mise.exe');
    expect(result!.order).toContain('exec -- claude');
    // info 短启动命令：mise exec（env 已注入进程）
    expect(result!.execOrder).toContain('mise.exe');
    expect(result!.execOrder).toContain('exec -- claude');
  });

  it('系统安装：不注入 MISE_*、保持 ambient PATH、直接调用可执行文件', async () => {
    mockDetectToolSource.mockResolvedValue('system');
    const result = await buildCodeCliTerminalOrder('claude-code');
    expect(result).not.toBeNull();
    // info env：不含任何 MISE_* 键，仍保留 provider 凭据
    expect(Object.keys(result!.env).some((k) => k.startsWith('MISE_'))).toBe(false);
    expect(result!.env.MISE_LOG_LEVEL).toBeUndefined();
    expect(result!.env.ANTHROPIC_AUTH_TOKEN).toBe('sk-test');
    // info PATH：保持 ambient（不前置 shims）
    expect(result!.env.PATH).toBe(process.env.PATH ?? '');
    // info 完整命令串：无 mise exec，直接 claude
    expect(result!.order).not.toContain('mise.exe');
    expect(result!.order).toContain('; claude');
    // info 短启动命令：直接调用可执行文件
    expect(result!.execOrder).toBe('claude');
  });

  it('托管安装：当前供应商配置带启动副指令时拼进 order 与 execOrder', async () => {
    mockDetectToolSource.mockResolvedValue('managed');
    mockResolveProviderConfigBlock.mockResolvedValue({ parameters: '--auto' });
    const result = await buildCodeCliTerminalOrder('claude-code');
    expect(result).not.toBeNull();
    // info 完整命令串与短启动命令都携带副指令（与面板启动同口径语义）
    expect(result!.order).toContain('exec -- claude --auto');
    expect(result!.execOrder).toBe(
      '& "$env:USERPROFILE\\.yuan-platform\\bin\\mise.exe" exec -- claude --auto',
    );
  });

  it('系统安装：副指令直接拼接在可执行文件后', async () => {
    mockDetectToolSource.mockResolvedValue('system');
    mockResolveProviderConfigBlock.mockResolvedValue({ parameters: '-p ok' });
    const result = await buildCodeCliTerminalOrder('claude-code');
    expect(result).not.toBeNull();
    expect(result!.order).toContain('; claude -p ok');
    expect(result!.execOrder).toBe('claude -p ok');
  });

  it('启动副指令含不安全字符：拒绝构建（不产出命令）', async () => {
    mockDetectToolSource.mockResolvedValue('managed');
    mockResolveProviderConfigBlock.mockResolvedValue({
      parameters: '--print; rm -rf /',
    });
    await expect(buildCodeCliTerminalOrder('claude-code')).rejects.toThrow(
      '启动参数包含不安全字符',
    );
  });
});
