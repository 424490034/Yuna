// info 编码 CLI 后端 handler 收敛测试（配置/安装/升级/版本/终端/启动/配置写入）

import type { CodeCliConfigs, CodeCliToolPreset } from '../../../../../../shared/types/codeCli';

// 共享 mock 状态，便于各用例重置
const mockStore = {
  getConfigs: jest.fn(),
  saveConfigs: jest.fn(),
};

jest.mock('../../../store/ai/codeCli', () => ({
  CodeCliStore: mockStore,
}));

const mockBinaryPreferenceStore = {
  getToolStates: jest.fn(),
  setToolState: jest.fn(),
  edit: jest.fn(),
};

jest.mock('../../../store/ai/binaryPreference', () => ({
  BinaryPreferenceStore: mockBinaryPreferenceStore,
}));

jest.mock('../../../../openclaw/services/providers/provider-service', () => ({
  getProviderService: jest.fn(),
}));

// info antigravity 隔离目录依赖 electron userData：测试重定向到固定 mock 路径（仅作字符串拼接，不实际写盘）
const mockUserDataPath = 'C:\\mock-user-data';
jest.mock('electron', () => ({
  app: { getPath: jest.fn(() => mockUserDataPath) },
}));

jest.mock('../../../../openclaw/utils/secure-storage', () => ({
  getApiKey: jest.fn(),
}));

// info OpenClaw auth-profiles 密钥回退读取（openclaw.json 种子账户的 key 托管在 gateway 侧）
jest.mock('../../../../openclaw/utils/openclaw-auth', () => ({
  getProviderApiKeyFromOpenClaw: jest.fn(),
}));

const presetFixture = (id: string, overrides: Partial<CodeCliToolPreset> = {}): CodeCliToolPreset => ({
  id: id as CodeCliToolPreset['id'],
  name: id,
  description: '',
  executable: id,
  packageName: `pkg-${id}`,
  install: 'npm',
  miseTool: `npm:pkg-${id}`,
  modelProtocol: null,
  launchKind: 'terminal',
  ...overrides,
});

jest.mock('../../../../../../shared/data/presets/codeCliTools', () => ({
  CODE_CLI_TOOL_PRESET_MAP: {
    'claude-code': presetFixture('claude-code', { modelProtocol: 'anthropic-messages', packageName: '@anthropic-ai/claude-code', executable: 'claude' }),
    'openai-codex': presetFixture('openai-codex', { modelProtocol: 'openai-responses', packageName: '@openai/codex', executable: 'codex' }),
    'antigravity-cli': presetFixture('antigravity-cli', { modelProtocol: 'gemini', packageName: 'google-antigravity/antigravity-cli', executable: 'agy' }),
    'hermes': presetFixture('hermes', { modelProtocol: 'anthropic-messages', packageName: 'hermes-agent', executable: 'hermes' }),
    'qoder-cli': presetFixture('qoder-cli', { loginHint: 'manual-login', executable: 'qoderclicn' }),
  },
}));

jest.mock('../../../../aiRuntime/codeCli/packageManager', () => ({
  installPackage: jest.fn(),
  uninstallPackage: jest.fn(),
  getInstalledVersion: jest.fn(),
  getLatestVersion: jest.fn(),
  findDependentPackages: jest.fn(),
  prunePackage: jest.fn(),
  invalidateLatestVersionCache: jest.fn(),
}));

jest.mock('../../../../binary/BinaryManager', () => ({
  BinaryManager: {
    installTool: jest.fn(),
    upgradeTool: jest.fn(),
    removeTool: jest.fn(),
    getInstalledVersion: jest.fn(),
    getLatestVersion: jest.fn(),
  },
}));

jest.mock('../../../../aiRuntime/codeCli/configBuilders', () => ({
  buildConfigFiles: jest.fn(),
  clearConfigFiles: jest.fn(),
  validateExistingConfigsParseable: jest.fn(() => null),
}));

jest.mock('../../../../aiRuntime/codeCli/configOwnLogin', () => ({
  buildOwnLoginFiles: jest.fn(),
}));

jest.mock('../../../../aiRuntime/codeCli/configWriter', () => ({
  writeConfigFiles: jest.fn(),
  readAllConfigFiles: jest.fn(),
}));

jest.mock('../../../../aiRuntime/codeCli/launcher', () => ({
  launchTool: jest.fn(),
}));

// info Hermes 配置写盘路由 mock：断言 writeConfig/clearConfig 接线经互斥入口而非全局写队列
jest.mock('../../../../aiRuntime/codeCli/hermesDashboard/service', () => ({
  writeHermesConfigFiles: jest.fn(),
}));

// info 系统安装判定来源（launch handler 据此透传 isSystemInstall）；默认 null=托管，保持既有启动语义
// info handlers 亦依赖 clearSystemProbeCache/refreshSystemProbe，一并 mock 避免真实模块加载
jest.mock('../../../../aiRuntime/codeCli/systemProbe', () => ({
  probeSystemExecutable: jest.fn(),
  clearSystemProbeCache: jest.fn(),
  refreshSystemProbe: jest.fn(),
}));

jest.mock('../../../../aiRuntime/codeCli/terminals', () => ({
  getAvailableTerminals: jest.fn(),
}));

// info DSH handler 收敛测试不覆盖 DeepSeek Harness 子系统，mock 该模块避免加载 yaml（browser ESM）导致套件失败
jest.mock('../codeCli/deepSeekHarness', () => ({
  startDeepSeekHarnessHandler: jest.fn(),
  stopDeepSeekHarnessHandler: jest.fn(),
  getDeepSeekHarnessStatusHandler: jest.fn(),
}));

const mockGatewayRuntime = jest.fn();

jest.mock('../../../../aiRuntime/gateway/runtimeResolver', () => ({
  resolveApiGatewayRuntime: () => mockGatewayRuntime(),
}));

// info 已配置本地模型网关解析（constructed 入参 → 运行时连接）
const mockConfiguredGatewayRuntime = jest.fn();

jest.mock('../../../../aiRuntime/gateway/localGateway/localGatewayConfiguredRuntime', () => ({
  resolveConfiguredGatewayRuntime: (...args: unknown[]) =>
    mockConfiguredGatewayRuntime(...args),
}));

import { getProviderService } from '../../../../openclaw/services/providers/provider-service';
import { getApiKey } from '../../../../openclaw/utils/secure-storage';
import { getProviderApiKeyFromOpenClaw } from '../../../../openclaw/utils/openclaw-auth';
import { installPackage, getInstalledVersion } from '../../../../aiRuntime/codeCli/packageManager';
import { BinaryManager } from '../../../../binary/BinaryManager';
import { buildConfigFiles, clearConfigFiles, validateExistingConfigsParseable } from '../../../../aiRuntime/codeCli/configBuilders';
import { buildOwnLoginFiles } from '../../../../aiRuntime/codeCli/configOwnLogin';
import { writeConfigFiles, readAllConfigFiles } from '../../../../aiRuntime/codeCli/configWriter';
import { writeHermesConfigFiles } from '../../../../aiRuntime/codeCli/hermesDashboard/service';
import { launchTool } from '../../../../aiRuntime/codeCli/launcher';
import { probeSystemExecutable, refreshSystemProbe } from '../../../../aiRuntime/codeCli/systemProbe';
import { getAvailableTerminals } from '../../../../aiRuntime/codeCli/terminals';
import {
  getConfigHandler,
  getConfigsLiteHandler,
  saveConfigHandler,
  installToolHandler,
  removeToolHandler,
  upgradeToolHandler,
  checkVersionHandler,
  getLatestVersionHandler,
  getAvailableTerminalsHandler,
  launchToolHandler,
  resolveProviderHandler,
  writeConfigFilesHandler,
  readConfigFilesHandler,
  clearConfigHandler,
  getConnectionHandler,
} from '../codeCli';
// info 直接调用共享运行时（install/upgrade 分流契约锁定，Task 4.5 回归）
import { runPackageInstall, detectToolSource, applyGatewayOverride } from '../codeCli/runtime';
// info ACP 驱动复用入口（结构化写盘核心路径抽函数）
import { writeForProvider } from '../codeCli/writeConfig';

// 构造统一请求体
const makeRequest = <T>(body: T) => ({ requestBody: { body } });

const mocked = {
  getProviderService: getProviderService as jest.Mock,
  getApiKey: getApiKey as jest.Mock,
  getProviderApiKeyFromOpenClaw: getProviderApiKeyFromOpenClaw as jest.Mock,
  installPackage: installPackage as jest.Mock,
  getInstalledVersion: getInstalledVersion as jest.Mock,
  buildConfigFiles: buildConfigFiles as jest.Mock,
  clearConfigFiles: clearConfigFiles as jest.Mock,
  validateExistingConfigsParseable: validateExistingConfigsParseable as jest.Mock,
  buildOwnLoginFiles: buildOwnLoginFiles as jest.Mock,
  writeConfigFiles: writeConfigFiles as jest.Mock,
  readAllConfigFiles: readAllConfigFiles as jest.Mock,
  writeHermesConfigFiles: writeHermesConfigFiles as jest.Mock,
  launchTool: launchTool as jest.Mock,
  probeSystemExecutable: probeSystemExecutable as jest.Mock,
  refreshSystemProbe: refreshSystemProbe as jest.Mock,
  getAvailableTerminals: getAvailableTerminals as jest.Mock,
};

// info BinaryManager 委托 mock（install/upgrade/remove/version 委托后统一断言对象）
const mockedBinary = {
  installTool: BinaryManager.installTool as jest.Mock,
  upgradeTool: BinaryManager.upgradeTool as jest.Mock,
  removeTool: BinaryManager.removeTool as jest.Mock,
  getInstalledVersion: BinaryManager.getInstalledVersion as jest.Mock,
  getLatestVersion: BinaryManager.getLatestVersion as jest.Mock,
};

// info 预置已解析 Provider（store current=p1 + providerService 账户 + apiKey），
// info 使非网关启动分支的 provider/model 校验通过（未显式传 providerId 时走 store current）
const mockResolvedProvider = (): void => {
  mocked.getProviderService.mockReturnValue({
    getAccount: jest
      .fn()
      .mockResolvedValue({ id: 'p1', label: 'P', baseUrl: 'https://x', model: 'm1' }),
    listAccounts: jest.fn().mockResolvedValue([]),
  });
  mocked.getApiKey.mockResolvedValue('sk');
};

beforeEach(() => {
  jest.clearAllMocks();
  mockStore.getConfigs.mockResolvedValue({});
  mockStore.saveConfigs.mockResolvedValue(undefined);
  mockBinaryPreferenceStore.getToolStates.mockResolvedValue({});
  mockBinaryPreferenceStore.setToolState.mockResolvedValue(undefined);
  mockBinaryPreferenceStore.edit.mockResolvedValue(undefined);
  // info 默认判定为托管安装（probe 未命中系统路径），保持既有启动语义
  mocked.probeSystemExecutable.mockResolvedValue(null);
  // info 默认无 OpenClaw auth-profiles 回退密钥（yuanx store 有 key 的既有用例语义不变）
  mocked.getProviderApiKeyFromOpenClaw.mockResolvedValue(null);
});

describe('getConfigHandler / saveConfigHandler', () => {
  it('获取配置返回 per-tool map', async () => {
    const configs = { 'claude-code': { providers: {}, current: null, installStatus: 'not-installed' } };
    mockBinaryPreferenceStore.getToolStates.mockResolvedValue(configs);
    const result = await getConfigHandler();
    expect(result.data).toEqual(configs);
  });

  it('轻量读取配置仅返回 store 快照，不触发系统探测写回', async () => {
    const configs = { 'claude-code': { providers: {}, current: null, installStatus: 'not-installed' } };
    mockBinaryPreferenceStore.getToolStates.mockResolvedValue(configs);
    const result = await getConfigsLiteHandler();
    expect(result.data).toEqual(configs);
    // info 轻量路径仅读不写（getConfigHandler 会清缓存并可能回填 installed-system 写库）
    expect(mockBinaryPreferenceStore.setToolState).not.toHaveBeenCalled();
  });

  it('保存配置全量覆盖并通过写队列', async () => {
    const configs = {};
    const result = await saveConfigHandler(makeRequest(configs));
    expect(result.data.ok).toBe(true);
    expect(mockBinaryPreferenceStore.edit).toHaveBeenCalledWith({ toolStates: configs });
  });

  it('保存配置字段级合并：入参旧 installStatus/version 不覆盖 store 现值', async () => {
    const existing = {
      'claude-code': {
        providers: { p1: { apiKey: 'k1' } },
        current: 'p1',
        terminal: 't1',
        directory: 'd1',
        installStatus: 'installed',
        version: '2.0.0',
      },
    };
    mockBinaryPreferenceStore.getToolStates.mockResolvedValue(existing);

    const result = await saveConfigHandler(
      makeRequest({
        'claude-code': {
          installStatus: 'not-installed',
          version: '1.0.0',
          latestVersion: '9.9.9',
        },
      } as unknown as CodeCliConfigs),
    );

    expect(result.data.ok).toBe(true);
    const saved = mockBinaryPreferenceStore.edit.mock.calls[0][0].toolStates['claude-code'];
    // info 后端维护字段（installStatus/version）保留 store 现值，不被前端旧快照覆盖
    expect(saved.installStatus).toBe('installed');
    expect(saved.version).toBe('2.0.0');
    // info latestVersion 不在可写字段白名单中，被丢弃
    expect(saved.latestVersion).toBeUndefined();
    // info 未提交的可写字段同样保留 store 现值
    expect(saved.current).toBe('p1');
    expect(saved.terminal).toBe('t1');
    expect(saved.directory).toBe('d1');
    expect(saved.providers).toEqual({ p1: { apiKey: 'k1' } });
  });

  it('保存配置字段级合并：入参带新 current 时覆盖 store 现值', async () => {
    const existing = {
      'claude-code': {
        providers: { p1: { apiKey: 'k1' } },
        current: 'p1',
        terminal: 't1',
        directory: 'd1',
        installStatus: 'installed',
        version: '2.0.0',
      },
    };
    mockBinaryPreferenceStore.getToolStates.mockResolvedValue(existing);

    await saveConfigHandler(
      makeRequest({
        'claude-code': { current: 'p2' },
      } as unknown as CodeCliConfigs),
    );

    const saved = mockBinaryPreferenceStore.edit.mock.calls[0][0].toolStates['claude-code'];
    // info 可写字段 current 被新值覆盖，其余保留 store 现值
    expect(saved.current).toBe('p2');
    expect(saved.installStatus).toBe('installed');
    expect(saved.version).toBe('2.0.0');
    expect(saved.providers).toEqual({ p1: { apiKey: 'k1' } });
  });

  it('保存配置字段级合并：入参 acpEnabled 持久化（前端开关不丢失）', async () => {
    const existing = {
      'claude-code': {
        providers: {},
        current: null,
        installStatus: 'installed' as const,
        acpEnabled: false,
      },
    };
    mockBinaryPreferenceStore.getToolStates.mockResolvedValue(existing);

    // info 入参显式带 acpEnabled: true → 覆盖 store 现值
    await saveConfigHandler(
      makeRequest({
        'claude-code': { acpEnabled: true },
      } as unknown as CodeCliConfigs),
    );
    let saved = mockBinaryPreferenceStore.edit.mock.calls[0][0].toolStates['claude-code'];
    expect(saved.acpEnabled).toBe(true);
    // info 后端维护字段仍保护
    expect(saved.installStatus).toBe('installed');

    // info 入参不带 acpEnabled → 保留 store 现值
    await saveConfigHandler(
      makeRequest({
        'claude-code': { current: 'p1' },
      } as unknown as CodeCliConfigs),
    );
    saved = mockBinaryPreferenceStore.edit.mock.calls[1][0].toolStates['claude-code'];
    expect(saved.acpEnabled).toBe(false);
  });

  it('保存配置字段级合并：入参 parameters 持久化/保留/清空（启动副指令跟随工具配置）', async () => {
    const existing = {
      'claude-code': {
        providers: {},
        current: null,
        installStatus: 'installed' as const,
        parameters: '--old',
      },
    };
    mockBinaryPreferenceStore.getToolStates.mockResolvedValue(existing);

    // info 入参带新 parameters → 覆盖 store 现值
    await saveConfigHandler(
      makeRequest({
        'claude-code': { parameters: '--auto' },
      } as unknown as CodeCliConfigs),
    );
    let saved = mockBinaryPreferenceStore.edit.mock.calls[0][0].toolStates['claude-code'];
    expect(saved.parameters).toBe('--auto');
    // info 后端维护字段仍保护
    expect(saved.installStatus).toBe('installed');

    // info 入参不带 parameters → 保留 store 现值
    await saveConfigHandler(
      makeRequest({
        'claude-code': { current: 'p1' },
      } as unknown as CodeCliConfigs),
    );
    saved = mockBinaryPreferenceStore.edit.mock.calls[1][0].toolStates['claude-code'];
    expect(saved.parameters).toBe('--old');

    // info 入参 parameters 为空串 → 清空（?? 仅回退 null/undefined，空串为显式清空）
    await saveConfigHandler(
      makeRequest({
        'claude-code': { parameters: '' },
      } as unknown as CodeCliConfigs),
    );
    saved = mockBinaryPreferenceStore.edit.mock.calls[2][0].toolStates['claude-code'];
    expect(saved.parameters).toBe('');
  });
});

describe('resolveProviderHandler', () => {
  it('合法 providerId 返回 apiKey/baseUrl/model/providerName', async () => {
    mocked.getProviderService.mockReturnValue({
      getAccount: jest.fn().mockResolvedValue({ id: 'p1', label: 'Provider1', baseUrl: 'https://x', model: 'm1' }),
      listAccounts: jest.fn().mockResolvedValue([]),
    });
    mocked.getApiKey.mockResolvedValue('sk-test');
    const result = await resolveProviderHandler(makeRequest({ providerId: 'p1' }));
    // info apiKey 脱敏（保留前 4 后 4 位，短 key 全掩码），完整密钥不随 HTTP 下发
    // info 契约含 ResolvedProviderConfig 可选字段：账户未配置 apiProtocol/headers 时透传 undefined，
    // info fallbackModels 兜底空数组（OpenCode/Pi 多模型展开依据）
    expect(result.data).toEqual({
      apiKey: '****',
      baseUrl: 'https://x',
      model: 'm1',
      providerName: 'Provider1',
      apiProtocol: undefined,
      headers: undefined,
      fallbackModels: [],
    });
  });

  it('非法 providerId 返回 null 不抛出', async () => {
    mocked.getProviderService.mockReturnValue({
      getAccount: jest.fn().mockResolvedValue(null),
      listAccounts: jest.fn().mockResolvedValue([]),
    });
    const result = await resolveProviderHandler(makeRequest({ providerId: 'nope' }));
    expect(result.data).toBeNull();
  });

  it('空 providerId 返回 null', async () => {
    const result = await resolveProviderHandler(makeRequest({ providerId: '' }));
    expect(result.data).toBeNull();
  });
});

describe('installToolHandler / upgradeToolHandler / removeToolHandler', () => {
  it('安装前刷新系统探测缓存，命中系统安装则跳过 mise 安装并标记 installed-system', async () => {
    mocked.probeSystemExecutable.mockResolvedValue('/usr/local/bin/claude');
    const result = await installToolHandler(makeRequest({ toolId: 'claude-code' }));
    expect(result.data.ok).toBe(true);
    expect(result.data.message).toContain('系统已安装');
    // info 安装前必须刷新缓存（面板打开期间外部新装系统 CLI 可被感知，避免误装 mise 副本）
    expect(mocked.refreshSystemProbe).toHaveBeenCalled();
    // info 不产生 shadow copy：绝不 lay down managed 副本
    expect(mockedBinary.installTool).not.toHaveBeenCalled();
    const calls = mockBinaryPreferenceStore.setToolState.mock.calls;
    expect(calls[calls.length - 1][1].installStatus).toBe('installed-system');
  });

  it('系统安装的 CLI 拒绝升级（不产生影子安装）', async () => {
    mockBinaryPreferenceStore.getToolStates.mockResolvedValue({ 'claude-code': { providers: {}, current: null, installStatus: 'installed-system' } });
    const result = await upgradeToolHandler(makeRequest({ toolId: 'claude-code' }));
    expect(result.data.ok).toBe(false);
    expect(result.data.message).toContain('系统安装');
    // info 委托 BinaryManager，系统安装拒绝时不触发升级
    expect(mockedBinary.upgradeTool).not.toHaveBeenCalled();
  });

  it('安装成功回读版本并落库为 installed', async () => {
    mockedBinary.installTool.mockResolvedValue({ ok: true, version: '2.0.0' });
    const result = await installToolHandler(makeRequest({ toolId: 'claude-code' }));
    expect(result.data.ok).toBe(true);
    expect(result.data.version).toBe('2.0.0');
    // info installTool 委托 BinaryManager（preset id 单参）
    expect(mockedBinary.installTool).toHaveBeenCalledWith('claude-code');
    const calls = mockBinaryPreferenceStore.setToolState.mock.calls;
    expect(calls[calls.length - 1][1].installStatus).toBe('installed');
    expect(calls[calls.length - 1][1].version).toBe('2.0.0');
  });

  it('安装失败返回错误并落库为 error', async () => {
    mockedBinary.installTool.mockResolvedValue({ ok: false, message: 'network error' });
    const result = await installToolHandler(makeRequest({ toolId: 'claude-code' }));
    expect(result.data.ok).toBe(false);
    expect(result.data.message).toBe('network error');
    const calls = mockBinaryPreferenceStore.setToolState.mock.calls;
    expect(calls[calls.length - 1][1].installStatus).toBe('error');
  });

  it('保存中间态失败时 installStatus 回退 error（状态机闭合）', async () => {
    mockedBinary.installTool.mockResolvedValue({ ok: true });
    // info 首次保存 installing 中间态失败（磁盘满），兜底重试成功
    mockBinaryPreferenceStore.setToolState.mockRejectedValueOnce(new Error('disk full'));
    const result = await installToolHandler(makeRequest({ toolId: 'claude-code' }));
    expect(result.data.ok).toBe(false);
    expect(result.data.message).toBe('保存安装状态失败，请检查磁盘空间');
    // info 兜底重试保存了 error 状态（installStatus 不再永久卡在 installing）
    expect(mockBinaryPreferenceStore.setToolState).toHaveBeenCalledTimes(2);
    const calls = mockBinaryPreferenceStore.setToolState.mock.calls;
    expect(calls[calls.length - 1][1].installStatus).toBe('error');
    // info 中间态保存失败后不继续执行安装
    expect(mockedBinary.installTool).not.toHaveBeenCalled();
  });

  it('升级复用安装编排并保存中间态与终态', async () => {
    mockedBinary.upgradeTool.mockResolvedValue({ ok: true, version: '3.0.0' });
    const result = await upgradeToolHandler(makeRequest({ toolId: 'claude-code' }));
    expect(result.data.ok).toBe(true);
    // info setToolState 写入次数 = 中间态 updating + 终态 installed
    expect(mockBinaryPreferenceStore.setToolState).toHaveBeenCalledTimes(2);
    const calls = mockBinaryPreferenceStore.setToolState.mock.calls;
    expect(calls[calls.length - 1][1].installStatus).toBe('installed');
    // info upgradeTool 委托 BinaryManager（preset id 单参，无 target 时不触发其内建 prune）
    expect(mockedBinary.upgradeTool).toHaveBeenCalledWith('claude-code');
  });

  it('移除工具卸载并重置状态', async () => {
    mockBinaryPreferenceStore.getToolStates.mockResolvedValue({ 'claude-code': { providers: { p1: {} }, current: 'p1', installStatus: 'installed' } });
    mockedBinary.removeTool.mockResolvedValue({ ok: true });
    const result = await removeToolHandler(makeRequest({ toolId: 'claude-code' }));
    expect(result.data.ok).toBe(true);
    // info removeTool 委托 BinaryManager（fail-closed 预检 / 依赖扫描 / 清理 / 复验残留全部内建）
    expect(mockedBinary.removeTool).toHaveBeenCalledWith('claude-code');
    const calls = mockBinaryPreferenceStore.setToolState.mock.calls;
    expect(calls[calls.length - 1][1].installStatus).toBe('not-installed');
  });

  it('移除工具预检失败（mise 不可读）时拒绝卸载，不执行卸载命令', async () => {
    mockBinaryPreferenceStore.getToolStates.mockResolvedValue({ 'claude-code': { providers: {}, current: null, installStatus: 'installed' } });
    mockedBinary.removeTool.mockResolvedValue({ ok: false, message: '无法确认安装状态，已阻止卸载：mise is broken' });
    const result = await removeToolHandler(makeRequest({ toolId: 'claude-code' }));
    expect(result.data.ok).toBe(false);
    expect(result.data.message).toContain('已阻止卸载');
  });

  it('移除工具存在依赖牵连时拒绝卸载（dependency_blocked）', async () => {
    mockBinaryPreferenceStore.getToolStates.mockResolvedValue({ 'claude-code': { providers: {}, current: null, installStatus: 'installed' } });
    mockedBinary.removeTool.mockResolvedValue({ ok: false, message: '存在依赖该工具的已安装工具，无法安全卸载：@openai/codex' });
    const result = await removeToolHandler(makeRequest({ toolId: 'claude-code' }));
    expect(result.data.ok).toBe(false);
    expect(result.data.message).toContain('无法安全卸载');
  });

  it('未知工具安装返回错误（非 preset 按 name 委托，未知 name 由 BinaryManager 拒绝）', async () => {
    mockedBinary.installTool.mockResolvedValue({ ok: false, message: '未知的工具: unknown' });
    const result = await installToolHandler(makeRequest({ toolId: 'unknown' }));
    expect(result.data.ok).toBe(false);
    // info 非 preset 不做系统跳过/面板幂等，直接按 name 薄委托 BinaryManager
    expect(mockedBinary.installTool).toHaveBeenCalledWith('unknown');
  });

  it('自定义工具按 name 委托 installTool（非 preset 薄委托）', async () => {
    mockedBinary.installTool.mockResolvedValue({ ok: true, version: '1.0.0' });
    const result = await installToolHandler(makeRequest({ toolId: 'my-cli' }));
    expect(result.data.ok).toBe(true);
    expect(result.data.version).toBe('1.0.0');
    // info 非 preset 不做系统跳过/面板幂等，按 name 单参委托 BinaryManager
    expect(mockedBinary.installTool).toHaveBeenCalledWith('my-cli');
  });

  it('自定义工具按 name 委托 upgradeTool（显式 target 双参）', async () => {
    mockedBinary.upgradeTool.mockResolvedValue({ ok: true, version: '1.0.0' });
    const result = await upgradeToolHandler(
      makeRequest({ toolId: 'my-cli', targetVersion: '1.0.0' }),
    );
    expect(result.data.ok).toBe(true);
    expect(result.data.version).toBe('1.0.0');
    // info 非 preset 不做 installed-system 拒绝，按 name 双参委托 BinaryManager
    expect(mockedBinary.upgradeTool).toHaveBeenCalledWith('my-cli', {
      targetVersion: '1.0.0',
    });
  });

  it('自定义工具按 name 委托 removeTool（非 preset 薄委托，不刷新系统探测）', async () => {
    mockedBinary.removeTool.mockResolvedValue({ ok: true });
    const result = await removeToolHandler(makeRequest({ toolId: 'my-cli' }));
    expect(result.data.ok).toBe(true);
    // info 非 preset 不做 installed-system 拒绝，按 name 单参委托 BinaryManager
    expect(mockedBinary.removeTool).toHaveBeenCalledWith('my-cli');
    // info 自定义工具无系统探测，卸载后不刷新系统探测缓存
    expect(mocked.refreshSystemProbe).not.toHaveBeenCalled();
  });

  it('升级携带 targetVersion 时委托 upgradeTool 双参（显式目标触发内建 prune）', async () => {
    mockedBinary.upgradeTool.mockResolvedValue({ ok: true, version: '2.0.0' });
    const result = await upgradeToolHandler(
      makeRequest({ toolId: 'claude-code', targetVersion: '2.0.0' }),
    );
    expect(result.data.ok).toBe(true);
    expect(result.data.version).toBe('2.0.0');
    // info 显式 target → upgradeTool 双参（其内建 mise prune 清理旧版本，Task 3.x 批准设计）
    expect(mockedBinary.upgradeTool).toHaveBeenCalledWith('claude-code', {
      targetVersion: '2.0.0',
    });
    // info 中间态 updating + 终态 installed 落库
    const calls = mockBinaryPreferenceStore.setToolState.mock.calls;
    expect(calls[calls.length - 1][1].installStatus).toBe('installed');
    expect(calls[calls.length - 1][1].version).toBe('2.0.0');
  });

  it('升级携带 targetVersion 失败时返回错误并落库 error', async () => {
    mockedBinary.upgradeTool.mockResolvedValue({ ok: false, message: '指定版本不存在' });
    const result = await upgradeToolHandler(
      makeRequest({ toolId: 'claude-code', targetVersion: '9.9.9' }),
    );
    expect(result.data.ok).toBe(false);
    expect(result.data.message).toBe('指定版本不存在');
    const calls = mockBinaryPreferenceStore.setToolState.mock.calls;
    expect(calls[calls.length - 1][1].installStatus).toBe('error');
  });

  it('runPackageInstall installing 分支携带 targetVersion 委托 installTool 双参', async () => {
    mockedBinary.installTool.mockResolvedValue({ ok: true, version: '1.0.0' });
    // info 签名已按 name 通用化：直接传工具 name（preset 传 preset.id 等价）
    const result = await runPackageInstall('claude-code', 'installing', '1.0.0');
    expect(result.ok).toBe(true);
    expect(result.version).toBe('1.0.0');
    // info installing + 显式 target → installTool 双参（runtime 分流契约）
    expect(mockedBinary.installTool).toHaveBeenCalledWith('claude-code', {
      targetVersion: '1.0.0',
    });
    // info 中间态 installing + 终态 installed 落库
    expect(mockBinaryPreferenceStore.setToolState).toHaveBeenCalledTimes(2);
  });
});

describe('checkVersionHandler / getLatestVersionHandler', () => {
  it('返回已安装版本', async () => {
    mockedBinary.getInstalledVersion.mockResolvedValue('1.2.3');
    const result = await checkVersionHandler(makeRequest({ toolId: 'claude-code' }));
    expect(result.data.version).toBe('1.2.3');
    expect(mockedBinary.getInstalledVersion).toHaveBeenCalledWith('claude-code');
  });

  it('返回 npm 最新版本', async () => {
    mockedBinary.getLatestVersion.mockResolvedValue('9.9.9');
    const result = await getLatestVersionHandler(makeRequest({ toolId: 'claude-code' }));
    expect(result.data.version).toBe('9.9.9');
    // info 委托 BinaryManager（preset id 单参，prerelease 特性内建）
    expect(mockedBinary.getLatestVersion).toHaveBeenCalledWith('claude-code');
  });

  it('未知工具版本返回 null（非 preset 无条件按 name 查询）', async () => {
    mockedBinary.getInstalledVersion.mockResolvedValue(null);
    const result = await checkVersionHandler(makeRequest({ toolId: 'unknown' }));
    expect(result.data.version).toBeNull();
    // info 非 preset 不再提前返回 null，按 name 查询由 BinaryManager 返回 null
    expect(mockedBinary.getInstalledVersion).toHaveBeenCalledWith('unknown');
  });

  it('自定义工具按 name 查询已安装版本（非 preset 不再返回 null）', async () => {
    mockedBinary.getInstalledVersion.mockResolvedValue('2.3.4');
    const result = await checkVersionHandler(makeRequest({ toolId: 'my-cli' }));
    expect(result.data.version).toBe('2.3.4');
    expect(mockedBinary.getInstalledVersion).toHaveBeenCalledWith('my-cli');
  });

  it('自定义工具按 name 查询 npm 最新版本（非 preset 不再返回 null）', async () => {
    mockedBinary.getLatestVersion.mockResolvedValue('8.8.8');
    const result = await getLatestVersionHandler(makeRequest({ toolId: 'my-cli' }));
    expect(result.data.version).toBe('8.8.8');
    expect(mockedBinary.getLatestVersion).toHaveBeenCalledWith('my-cli');
  });
});

describe('getAvailableTerminalsHandler', () => {
  it('返回三平台终端列表', async () => {
    const terminals = [{ id: 'CMD', name: 'Command Prompt', command: '' }];
    mocked.getAvailableTerminals.mockResolvedValue(terminals);
    const result = await getAvailableTerminalsHandler();
    expect(result.data.terminals).toEqual(terminals);
  });
});

describe('launchToolHandler loginFlow 登录流', () => {
  it('loginFlow 时固定追加 /login 且不解析 provider', async () => {
    mockBinaryPreferenceStore.getToolStates.mockResolvedValue({ 'claude-code': { providers: {}, current: null, installStatus: 'installed' } });
    mockedBinary.getInstalledVersion.mockResolvedValue('1.2.3');
    mocked.launchTool.mockResolvedValue({ success: true });
    const input = {
      toolId: 'claude-code',
      executable: 'claude',
      directory: '/work',
      terminal: 'CMD',
      loginFlow: true,
    };
    const result = await launchToolHandler(makeRequest(input));
    expect(result.data.success).toBe(true);
    // info 固定 /login 参数 + 清空 provider/model，不注入凭据；默认托管判定透传 isSystemInstall=false
    expect(mocked.launchTool).toHaveBeenCalledWith(
      expect.objectContaining({
        parameters: '/login',
        providerId: undefined,
        modelId: undefined,
      }),
      expect.any(Object),
      { isSystemInstall: false },
    );
    // info 不走 provider 解析（providerService.getAccount 不被调用）
    expect(mocked.getProviderService().getAccount).not.toHaveBeenCalled();
  });
});

describe('launchToolHandler 懒安装', () => {
  it('未安装时先走安装再拉起', async () => {
    mockBinaryPreferenceStore.getToolStates.mockResolvedValue({ 'claude-code': { providers: { p1: {} }, current: 'p1', installStatus: 'not-installed' } });
    // info 首次探测 null 视为未装触发安装；版本回读改取 installTool 返回值（不再二次调用 getInstalledVersion）
    mockedBinary.getInstalledVersion.mockResolvedValue(null);
    mockedBinary.installTool.mockResolvedValue({ ok: true, version: '2.0.0' });
    mocked.launchTool.mockResolvedValue({ success: true });
    // info 启动分支走 store current 解析 provider（非网关分支要求 provider + model）
    mockResolvedProvider();
    const input = { toolId: 'claude-code', executable: 'claude', directory: '/work', terminal: 'CMD' };
    const result = await launchToolHandler(makeRequest(input));
    expect(result.data.success).toBe(true);
    // info 先安装后拉起：installTool 单参委托 BinaryManager（preset 安装特性内建）
    expect(mockedBinary.installTool).toHaveBeenCalledWith('claude-code');
    expect(mocked.launchTool).toHaveBeenCalled();
  });

  it('未安装且安装失败时返回失败不拉起', async () => {
    mockBinaryPreferenceStore.getToolStates.mockResolvedValue({ 'claude-code': { providers: {}, current: null, installStatus: 'not-installed' } });
    mockedBinary.getInstalledVersion.mockResolvedValue(null);
    mockedBinary.installTool.mockResolvedValue({ ok: false, message: 'npm registry 超时' });
    const input = { toolId: 'claude-code', executable: 'claude', directory: '/work', terminal: 'CMD' };
    const result = await launchToolHandler(makeRequest(input));
    expect(result.data.success).toBe(false);
    expect(result.data.message).toContain('安装失败');
    expect(mocked.launchTool).not.toHaveBeenCalled();
  });

  it('已安装时跳过安装直接拉起', async () => {
    mockBinaryPreferenceStore.getToolStates.mockResolvedValue({ 'claude-code': { providers: { p1: {} }, current: 'p1', installStatus: 'installed' } });
    mockedBinary.getInstalledVersion.mockResolvedValue('1.2.3');
    mocked.launchTool.mockResolvedValue({ success: true });
    // info 启动分支走 store current 解析 provider（非网关分支要求 provider + model）
    mockResolvedProvider();
    const input = { toolId: 'claude-code', executable: 'claude', directory: '/work', terminal: 'CMD' };
    const result = await launchToolHandler(makeRequest(input));
    expect(result.data.success).toBe(true);
    expect(mockedBinary.installTool).not.toHaveBeenCalled();
    expect(mocked.launchTool).toHaveBeenCalled();
  });

  it('探测抛异常但 store 为 installed 时不阻塞直接拉起', async () => {
    mockBinaryPreferenceStore.getToolStates.mockResolvedValue({ 'claude-code': { providers: { p1: {} }, current: 'p1', installStatus: 'installed' } });
    mockedBinary.getInstalledVersion.mockRejectedValueOnce(new Error('spawn 超时'));
    mocked.launchTool.mockResolvedValue({ success: true });
    // info 启动分支走 store current 解析 provider（非网关分支要求 provider + model）
    mockResolvedProvider();
    const input = { toolId: 'claude-code', executable: 'claude', directory: '/work', terminal: 'CMD' };
    const result = await launchToolHandler(makeRequest(input));
    expect(result.data.success).toBe(true);
    expect(mockedBinary.installTool).not.toHaveBeenCalled();
    expect(mocked.launchTool).toHaveBeenCalled();
  });

  it('探测抛异常且 store 非 installed 时触发安装兜底', async () => {
    mockBinaryPreferenceStore.getToolStates.mockResolvedValue({ 'claude-code': { providers: { p1: {} }, current: 'p1', installStatus: 'not-installed' } });
    // info 仅首次探测 reject（一次性探测故障）；安装后版本回读取 installTool 返回值
    mockedBinary.getInstalledVersion.mockRejectedValueOnce(new Error('spawn 超时'));
    mockedBinary.installTool.mockResolvedValue({ ok: true, version: '2.0.0' });
    mocked.launchTool.mockResolvedValue({ success: true });
    // info 启动分支走 store current 解析 provider（非网关分支要求 provider + model）
    mockResolvedProvider();
    const input = { toolId: 'claude-code', executable: 'claude', directory: '/work', terminal: 'CMD' };
    const result = await launchToolHandler(makeRequest(input));
    expect(result.data.success).toBe(true);
    expect(mockedBinary.installTool).toHaveBeenCalled();
  });
});

describe('launchToolHandler', () => {
  it('转发启动结果并注入 env', async () => {
    mockBinaryPreferenceStore.getToolStates.mockResolvedValue({ 'claude-code': { providers: { p1: {} }, current: 'p1', installStatus: 'installed' } });
    mockedBinary.getInstalledVersion.mockResolvedValue('1.2.3');
    mocked.launchTool.mockResolvedValue({ success: true });
    // info 启动分支走 store current 解析 provider（非网关分支要求 provider + model）
    mockResolvedProvider();
    const input = { toolId: 'claude-code', executable: 'claude', directory: '/work', terminal: 'CMD', parameters: '--continue' };
    const result = await launchToolHandler(makeRequest(input));
    expect(result.data.success).toBe(true);
    expect(mocked.launchTool).toHaveBeenCalled();
    const [, env] = mocked.launchTool.mock.calls[0];
    expect(env).toBeDefined();
  });

  it('系统 PATH 已有安装时常规启动透传 isSystemInstall=true', async () => {
    mockBinaryPreferenceStore.getToolStates.mockResolvedValue({ 'claude-code': { providers: { p1: {} }, current: 'p1', installStatus: 'installed-system' } });
    // info 纯系统安装：托管探测无版本，仅系统 PATH 命中 → source=system
    mockedBinary.getInstalledVersion.mockResolvedValue(null);
    mocked.probeSystemExecutable.mockResolvedValue('/usr/local/bin/claude');
    mocked.launchTool.mockResolvedValue({ success: true });
    // info 启动分支走 store current 解析 provider（非网关分支要求 provider + model）
    mockResolvedProvider();
    const input = { toolId: 'claude-code', executable: 'claude', directory: '/work', terminal: 'CMD' };
    const result = await launchToolHandler(makeRequest(input));
    expect(result.data.success).toBe(true);
    expect(mocked.launchTool).toHaveBeenCalledWith(
      expect.any(Object),
      expect.any(Object),
      { isSystemInstall: true },
    );
  });

  it('系统安装启动 executable 覆盖为探测绝对路径（npm .cmd shim 兼容）', async () => {
    mockBinaryPreferenceStore.getToolStates.mockResolvedValue({ 'claude-code': { providers: { p1: {} }, current: 'p1', installStatus: 'installed-system' } });
    // info 纯系统安装：npm 全局安装产物为 .cmd shim，启动须用探测绝对路径而非裸名强制补 .exe
    mockedBinary.getInstalledVersion.mockResolvedValue(null);
    mocked.probeSystemExecutable.mockResolvedValue('C:\\Users\\me\\AppData\\Roaming\\npm\\claude.cmd');
    mocked.launchTool.mockResolvedValue({ success: true });
    mockResolvedProvider();
    const input = { toolId: 'claude-code', executable: 'claude', directory: '/work', terminal: 'CMD' };
    const result = await launchToolHandler(makeRequest(input));
    expect(result.data.success).toBe(true);
    expect(mocked.launchTool).toHaveBeenCalledWith(
      expect.objectContaining({ executable: 'C:\\Users\\me\\AppData\\Roaming\\npm\\claude.cmd' }),
      expect.any(Object),
      { isSystemInstall: true },
    );
  });

  it('系统安装 loginFlow 启动 executable 同样覆盖为探测绝对路径', async () => {
    mockBinaryPreferenceStore.getToolStates.mockResolvedValue({ 'claude-code': { providers: {}, current: null, installStatus: 'installed-system' } });
    mockedBinary.getInstalledVersion.mockResolvedValue(null);
    mocked.probeSystemExecutable.mockResolvedValue('C:\\Users\\me\\AppData\\Roaming\\npm\\claude.cmd');
    mocked.launchTool.mockResolvedValue({ success: true });
    const input = { toolId: 'claude-code', executable: 'claude', directory: '/work', terminal: 'CMD', loginFlow: true };
    const result = await launchToolHandler(makeRequest(input));
    expect(result.data.success).toBe(true);
    expect(mocked.launchTool).toHaveBeenCalledWith(
      expect.objectContaining({
        executable: 'C:\\Users\\me\\AppData\\Roaming\\npm\\claude.cmd',
        parameters: '/login',
      }),
      expect.any(Object),
      { isSystemInstall: true },
    );
  });

  it('系统安装 antigravity 启动 executable 同样覆盖为探测绝对路径', async () => {
    mockBinaryPreferenceStore.getToolStates.mockResolvedValue({ 'antigravity-cli': { providers: { p1: {} }, current: 'p1', installStatus: 'installed-system' } });
    mockedBinary.getInstalledVersion.mockResolvedValue(null);
    mocked.probeSystemExecutable.mockResolvedValue('C:\\Users\\me\\AppData\\Roaming\\npm\\agy.cmd');
    mocked.launchTool.mockResolvedValue({ success: true });
    mockResolvedProvider();
    const input = { toolId: 'antigravity-cli', executable: 'agy', directory: '/work', terminal: 'CMD', providerId: 'p1', modelId: 'gemini-2.5-flash' };
    const result = await launchToolHandler(makeRequest(input));
    expect(result.data.success).toBe(true);
    const [launchInput] = mocked.launchTool.mock.calls[0];
    expect(launchInput.executable).toBe('C:\\Users\\me\\AppData\\Roaming\\npm\\agy.cmd');
    expect(launchInput.geminiDir).toBeTruthy();
  });

  it('系统 PATH 已有安装时 loginFlow 同样透传 isSystemInstall=true', async () => {
    mockBinaryPreferenceStore.getToolStates.mockResolvedValue({ 'claude-code': { providers: {}, current: null, installStatus: 'installed-system' } });
    // info 纯系统安装：托管探测无版本，仅系统 PATH 命中 → source=system
    mockedBinary.getInstalledVersion.mockResolvedValue(null);
    mocked.probeSystemExecutable.mockResolvedValue('/usr/local/bin/claude');
    mocked.launchTool.mockResolvedValue({ success: true });
    const input = { toolId: 'claude-code', executable: 'claude', directory: '/work', terminal: 'CMD', loginFlow: true };
    const result = await launchToolHandler(makeRequest(input));
    expect(result.data.success).toBe(true);
    expect(mocked.launchTool).toHaveBeenCalledWith(
      expect.objectContaining({ parameters: '/login' }),
      expect.any(Object),
      { isSystemInstall: true },
    );
  });

  it('双装（托管 + 系统 PATH）时托管优先，isSystemInstall=false', async () => {
    mockBinaryPreferenceStore.getToolStates.mockResolvedValue({ 'claude-code': { providers: { p1: {} }, current: 'p1', installStatus: 'installed' } });
    // info 托管探测命中版本，即使系统 PATH 也命中，仍判定托管（availability.source 托管优先）
    mockedBinary.getInstalledVersion.mockResolvedValue('1.2.3');
    mocked.probeSystemExecutable.mockResolvedValue('/usr/local/bin/claude');
    mocked.launchTool.mockResolvedValue({ success: true });
    mockResolvedProvider();
    const input = { toolId: 'claude-code', executable: 'claude', directory: '/work', terminal: 'CMD' };
    const result = await launchToolHandler(makeRequest(input));
    expect(result.data.success).toBe(true);
    expect(mocked.launchTool).toHaveBeenCalledWith(
      expect.any(Object),
      expect.any(Object),
      { isSystemInstall: false },
    );
  });

  it('未知工具启动返回失败', async () => {
    const result = await launchToolHandler(makeRequest({ toolId: 'unknown', executable: 'x', directory: '/', terminal: 'CMD' }));
    expect(result.data.success).toBe(false);
  });

  it('网关模式启动：env 用网关地址/key，model 转地址格式', async () => {
    mockBinaryPreferenceStore.getToolStates.mockResolvedValue({ 'claude-code': { providers: {}, current: 'p1', installStatus: 'installed' } });
    mocked.getProviderService.mockReturnValue({
      getAccount: jest.fn().mockResolvedValue({ id: 'p1', label: 'P', baseUrl: 'https://real.example', model: 'claude-sonnet-4' }),
      listAccounts: jest.fn().mockResolvedValue([]),
    });
    mocked.getApiKey.mockResolvedValue('sk-real');
    mockGatewayRuntime.mockResolvedValue({ baseUrl: 'http://127.0.0.1:9100', apiKey: 'gw-key' });
    mocked.launchTool.mockResolvedValue({ success: true });
    const input = { toolId: 'claude-code', executable: 'claude', directory: '/work', terminal: 'CMD', providerId: 'p1', gateway: true };
    const result = await launchToolHandler(makeRequest(input));
    expect(result.data.success).toBe(true);
    const [, env] = mocked.launchTool.mock.calls[0];
    expect(env).toEqual(expect.objectContaining({
      ANTHROPIC_BASE_URL: 'http://127.0.0.1:9100',
      ANTHROPIC_AUTH_TOKEN: 'gw-key',
      ANTHROPIC_MODEL: 'p1:claude-sonnet-4',
    }));
    expect(env.ANTHROPIC_AUTH_TOKEN).not.toBe('sk-real');
    // launchTool 收到的 modelId 为网关地址格式（供 gemini --model 使用）
    expect(mocked.launchTool.mock.calls[0][0].modelId).toBe('p1:claude-sonnet-4');
  });

  it('已配置网关启动：env 用网关地址/key，model 保持裸名', async () => {
    mockedBinary.getInstalledVersion.mockResolvedValue('1.0.0');
    mockConfiguredGatewayRuntime.mockReturnValue({
      gatewayId: 'g1',
      gatewayName: 'Local G1',
      baseUrl: 'http://127.0.0.1:23400',
      apiKey: 'lgw-key',
      protocol: 'anthropic-messages',
      providerProtocol: 'anthropic-messages',
      providerId: 'provider-a',
      providerLabel: 'A',
      modelId: 'glm-5',
      modelLabel: 'GLM-5',
      running: true,
    });
    mocked.launchTool.mockResolvedValue({ success: true });
    const result = await launchToolHandler(
      makeRequest({
        toolId: 'claude-code',
        executable: 'claude',
        directory: '/work',
        terminal: 'CMD',
        gateway: true,
        gatewaySource: 'configured',
        gatewayId: 'g1',
        modelId: 'glm-5',
      }),
    );
    expect(result.data.success).toBe(true);
    expect(mocked.getProviderService).not.toHaveBeenCalled();
    const [launchInput, env] = mocked.launchTool.mock.calls[0];
    expect(launchInput.modelId).toBe('glm-5');
    expect(env).toEqual(
      expect.objectContaining({
        ANTHROPIC_BASE_URL: 'http://127.0.0.1:23400',
        ANTHROPIC_AUTH_TOKEN: 'lgw-key',
        ANTHROPIC_MODEL: 'glm-5',
      }),
    );
  });

  it('已配置网关启动 antigravity：modelId 使用裸模型名，不走供应商寻址', async () => {
    mockedBinary.getInstalledVersion.mockResolvedValue('1.0.0');
    mockConfiguredGatewayRuntime.mockReturnValue({
      gatewayId: 'g1',
      gatewayName: 'Local G1',
      baseUrl: 'http://127.0.0.1:23400',
      apiKey: 'lgw-key',
      protocol: 'gemini',
      providerProtocol: 'google-gemini',
      providerId: 'provider-a',
      providerLabel: 'A',
      modelId: 'gemini-2.5-pro',
      modelLabel: 'Gemini 2.5 Pro',
      running: true,
    });
    mocked.launchTool.mockResolvedValue({ success: true });
    const result = await launchToolHandler(
      makeRequest({
        toolId: 'antigravity-cli',
        executable: 'agy',
        directory: '/work',
        terminal: 'CMD',
        gateway: true,
        gatewaySource: 'configured',
        gatewayId: 'g1',
        modelId: 'gemini-2.5-pro',
      }),
    );
    expect(result.data.success).toBe(true);
    const [launchInput, env] = mocked.launchTool.mock.calls[0];
    expect(launchInput.modelId).toBe('gemini-2.5-pro');
    expect(env).toEqual(
      expect.objectContaining({
        GEMINI_API_KEY: 'lgw-key',
        GOOGLE_GEMINI_BASE_URL: 'http://127.0.0.1:23400',
      }),
    );
  });

  it('网关模式启动 antigravity：env 注入网关地址/key，modelId 为 gemini-api 地址格式', async () => {
    mockBinaryPreferenceStore.getToolStates.mockResolvedValue({ 'antigravity-cli': { providers: {}, current: 'p1', installStatus: 'installed' } });
    mocked.getProviderService.mockReturnValue({
      getAccount: jest.fn().mockResolvedValue({ id: 'p1', label: 'P', baseUrl: 'https://real.example', model: 'gemini-2.5-pro' }),
      listAccounts: jest.fn().mockResolvedValue([]),
    });
    mocked.getApiKey.mockResolvedValue('sk-real');
    mockGatewayRuntime.mockResolvedValue({ baseUrl: 'http://127.0.0.1:9100', apiKey: 'gw-key' });
    mocked.launchTool.mockResolvedValue({ success: true });
    const input = { toolId: 'antigravity-cli', executable: 'agy', directory: '/work', terminal: 'CMD', providerId: 'p1', gateway: true };
    const result = await launchToolHandler(makeRequest(input));
    expect(result.data.success).toBe(true);
    const [launchInput, env] = mocked.launchTool.mock.calls[0];
    // info antigravity 网关地址：gemini-api://<providerId>/models/<model>
    expect(launchInput.modelId).toBe('gemini-api://p1/models/gemini-2.5-pro');
    expect(env).toEqual(expect.objectContaining({
      GEMINI_API_KEY: 'gw-key',
      GOOGLE_GEMINI_BASE_URL: 'http://127.0.0.1:9100',
    }));
    expect(env.GEMINI_API_KEY).not.toBe('sk-real');
  });

  it('写入 antigravity（非文件配置工具）被拦截返回失败', async () => {
    const result = await writeConfigFilesHandler(makeRequest({ toolId: 'antigravity-cli', providerId: 'p1', gateway: true }));
    // info antigravity 凭据仅 env 注入、不写盘，写配置入口直接拒绝
    expect(result.data.success).toBe(false);
    expect(result.data.message).toContain('无需写入配置文件');
    expect(mocked.buildConfigFiles).not.toHaveBeenCalled();
  });

  it('直连模式启动 antigravity：modelId 保持原样', async () => {
    mockBinaryPreferenceStore.getToolStates.mockResolvedValue({ 'antigravity-cli': { providers: {}, current: 'p1', installStatus: 'installed' } });
    mocked.getProviderService.mockReturnValue({
      getAccount: jest.fn().mockResolvedValue({ id: 'p1', label: 'P', baseUrl: 'https://api.google.com', model: 'gemini-2.5-pro' }),
      listAccounts: jest.fn().mockResolvedValue([]),
    });
    mocked.getApiKey.mockResolvedValue('sk-real');
    mocked.launchTool.mockResolvedValue({ success: true });
    const input = { toolId: 'antigravity-cli', executable: 'agy', directory: '/work', terminal: 'CMD', providerId: 'p1', modelId: 'gemini-2.5-flash' };
    const result = await launchToolHandler(makeRequest(input));
    expect(result.data.success).toBe(true);
    const [launchInput, env] = mocked.launchTool.mock.calls[0];
    expect(launchInput.modelId).toBe('gemini-2.5-flash');
    expect(env).toEqual(expect.objectContaining({
      GEMINI_API_KEY: 'sk-real',
      GOOGLE_GEMINI_BASE_URL: 'https://api.google.com',
    }));
    expect(launchInput.geminiDir).toBeTruthy();
  });

  it('直连启动 modelId 为目录 id（provider/model）时剥离前缀再透传', async () => {
    mockBinaryPreferenceStore.getToolStates.mockResolvedValue({ 'claude-code': { providers: {}, current: 'p1', installStatus: 'installed' } });
    mocked.getProviderService.mockReturnValue({
      getAccount: jest.fn().mockResolvedValue({ id: 'p1', label: 'P', baseUrl: 'https://x', model: 'm1' }),
      listAccounts: jest.fn().mockResolvedValue([]),
    });
    mocked.getApiKey.mockResolvedValue('sk');
    mocked.launchTool.mockResolvedValue({ success: true });
    const input = { toolId: 'claude-code', executable: 'claude', directory: '/work', terminal: 'CMD', providerId: 'p1', modelId: 'p1/claude-sonnet-4-5' };
    const result = await launchToolHandler(makeRequest(input));
    expect(result.data.success).toBe(true);
    const [launchInput, env] = mocked.launchTool.mock.calls[0];
    expect(launchInput.modelId).toBe('claude-sonnet-4-5');
    expect(env).toEqual(expect.objectContaining({ ANTHROPIC_MODEL: 'claude-sonnet-4-5' }));
  });

  it('网关模式但网关启动失败返回失败', async () => {
    mockBinaryPreferenceStore.getToolStates.mockResolvedValue({ 'claude-code': { providers: {}, current: 'p1', installStatus: 'installed' } });
    mocked.getProviderService.mockReturnValue({
      getAccount: jest.fn().mockResolvedValue({ id: 'p1', label: 'P', baseUrl: 'https://real.example', model: 'm1' }),
      listAccounts: jest.fn().mockResolvedValue([]),
    });
    mocked.getApiKey.mockResolvedValue('sk-real');
    mockGatewayRuntime.mockResolvedValue(null);
    const result = await launchToolHandler(makeRequest({ toolId: 'claude-code', executable: 'claude', directory: '/work', terminal: 'CMD', providerId: 'p1', gateway: true }));
    expect(result.data.success).toBe(false);
    expect(mocked.launchTool).not.toHaveBeenCalled();
  });

  it('自定义工具启动放行：provider-less 跳过 provider/model 校验', async () => {
    mockBinaryPreferenceStore.getToolStates.mockResolvedValue({ 'my-cli': { providers: {}, current: null, installStatus: 'installed' } });
    // info 已装（托管探测命中版本）→ ensureToolInstalled 直接放行，不触发安装
    mockedBinary.getInstalledVersion.mockResolvedValue('1.0.0');
    mocked.launchTool.mockResolvedValue({ success: true });
    const input = { toolId: 'my-cli', executable: 'my-cli', directory: '/work', terminal: 'CMD' };
    const result = await launchToolHandler(makeRequest(input));
    expect(result.data.success).toBe(true);
    // info 自定义工具按 name 懒安装校验（ensureToolInstalled('my-cli', 'my-cli') 内查版本）
    expect(mockedBinary.getInstalledVersion).toHaveBeenCalledWith('my-cli');
    // info 自定义工具视为 provider-less：未指定 providerId 也直接拉起，不报「未指定模型供应商」
    expect(mocked.launchTool).toHaveBeenCalled();
  });

  it('自定义工具 executable 白名单拒绝：executable 必须等于 toolId', async () => {
    const result = await launchToolHandler(
      makeRequest({ toolId: 'my-cli', executable: 'rm', directory: '/work', terminal: 'CMD' }),
    );
    expect(result.data.success).toBe(false);
    expect(result.data.message).toContain('可执行文件名不匹配');
    expect(mocked.launchTool).not.toHaveBeenCalled();
  });
});

describe('detectToolSource 安装来源探测（只读，不触发安装）', () => {
  it('托管：mise 探测命中版本 → managed，不触发系统 PATH 探测', async () => {
    mockedBinary.getInstalledVersion.mockResolvedValue('1.2.3');
    const source = await detectToolSource('claude-code', 'claude');
    expect(source).toBe('managed');
    expect(mocked.probeSystemExecutable).not.toHaveBeenCalled();
  });

  it('系统：mise 无版本 + 系统 PATH 命中 → system', async () => {
    mockedBinary.getInstalledVersion.mockResolvedValue(null);
    mocked.probeSystemExecutable.mockResolvedValue('/usr/local/bin/claude');
    const source = await detectToolSource('claude-code', 'claude');
    expect(source).toBe('system');
    expect(mocked.probeSystemExecutable).toHaveBeenCalledWith('claude');
  });

  it('未装：mise 无版本 + 系统 PATH 未命中 + store 无记录 → null', async () => {
    mockedBinary.getInstalledVersion.mockResolvedValue(null);
    mocked.probeSystemExecutable.mockResolvedValue(null);
    const source = await detectToolSource('claude-code', 'claude');
    expect(source).toBeNull();
  });

  it('探测异常 + store 记录 installed → 按持久化状态兜底 managed', async () => {
    mockedBinary.getInstalledVersion.mockRejectedValue(new Error('mise down'));
    mockBinaryPreferenceStore.getToolStates.mockResolvedValue({
      'claude-code': { providers: {}, current: null, installStatus: 'installed' },
    });
    const source = await detectToolSource('claude-code', 'claude');
    expect(source).toBe('managed');
    // info store 兜底命中后不再探测系统 PATH
    expect(mocked.probeSystemExecutable).not.toHaveBeenCalled();
  });

  it('探测异常 + store 无记录 + 系统 PATH 命中 → system', async () => {
    mockedBinary.getInstalledVersion.mockRejectedValue(new Error('mise down'));
    mockBinaryPreferenceStore.getToolStates.mockResolvedValue({});
    mocked.probeSystemExecutable.mockResolvedValue('C:\\bin\\claude.exe');
    const source = await detectToolSource('claude-code', 'claude');
    expect(source).toBe('system');
  });
});

describe('writeConfigFilesHandler', () => {
  it('按 providerId 解析后构建并事务写入', async () => {
    mockBinaryPreferenceStore.getToolStates.mockResolvedValue({ 'claude-code': { providers: { p1: { modelId: 'claude-3' } }, current: 'p1', installStatus: 'installed' } });
    mocked.getProviderService.mockReturnValue({
      getAccount: jest.fn().mockResolvedValue({ id: 'p1', label: 'P', baseUrl: 'https://x', model: 'm1' }),
      listAccounts: jest.fn().mockResolvedValue([]),
    });
    mocked.getApiKey.mockResolvedValue('sk');
    mocked.buildConfigFiles.mockReturnValue([{ target: 'claude-settings', content: '{}' }]);
    mocked.writeConfigFiles.mockResolvedValue({ ok: true });
    const result = await writeConfigFilesHandler(makeRequest({ toolId: 'claude-code', providerId: 'p1' }));
    expect(result.data.success).toBe(true);
    // info buildConfigFiles 双参调用（第 2 参为磁盘已有配置合并保留用户键）
    const [buildCtx] = mocked.buildConfigFiles.mock.calls[0];
    expect(buildCtx).toEqual(expect.objectContaining({ preset: expect.objectContaining({ id: 'claude-code' }) }));
    expect(mocked.writeConfigFiles).toHaveBeenCalledWith('claude-code', [{ target: 'claude-settings', content: '{}' }]);
  });

  it('磁盘已有配置语法错误时中止写入，返回修复指引', async () => {
    mockBinaryPreferenceStore.getToolStates.mockResolvedValue({ 'claude-code': { providers: { p1: { modelId: 'claude-3' } }, current: 'p1', installStatus: 'installed' } });
    mocked.getProviderService.mockReturnValue({
      getAccount: jest.fn().mockResolvedValue({ id: 'p1', label: 'P', baseUrl: 'https://x', model: 'm1' }),
      listAccounts: jest.fn().mockResolvedValue([]),
    });
    mocked.getApiKey.mockResolvedValue('sk');
    mocked.validateExistingConfigsParseable.mockReturnValueOnce('配置文件 Claude settings.json 语法错误，已中止写入');
    const result = await writeConfigFilesHandler(makeRequest({ toolId: 'claude-code', providerId: 'p1' }));
    expect(result.data.success).toBe(false);
    expect(result.data.message).toContain('语法错误');
    expect(mocked.buildConfigFiles).not.toHaveBeenCalled();
    expect(mocked.writeConfigFiles).not.toHaveBeenCalled();
  });

  it('providerId 未配置 API Key 返回失败', async () => {
    mocked.getProviderService.mockReturnValue({
      getAccount: jest.fn().mockResolvedValue({ id: 'p1', label: 'P', baseUrl: 'https://x', model: 'm1' }),
      listAccounts: jest.fn().mockResolvedValue([]),
    });
    mocked.getApiKey.mockResolvedValue(null);
    const result = await writeConfigFilesHandler(makeRequest({ toolId: 'claude-code', providerId: 'p1' }));
    expect(result.data.success).toBe(false);
    expect(mocked.writeConfigFiles).not.toHaveBeenCalled();
  });

  it('yuanx store 无 key 时回退 OpenClaw auth-profiles 取钥（openclaw.json 种子账户）', async () => {
    mockBinaryPreferenceStore.getToolStates.mockResolvedValue({ 'claude-code': { providers: { 'custom-customc3': { modelId: 'deepseek-v4-flash' } }, current: 'custom-customc3', installStatus: 'installed' } });
    mocked.getProviderService.mockReturnValue({
      getAccount: jest.fn().mockResolvedValue({ id: 'custom-customc3', label: 'Custom', baseUrl: 'https://real.example', model: 'deepseek-v4-flash' }),
      listAccounts: jest.fn().mockResolvedValue([]),
    });
    // info yuanx store 空（种子账户特征），OpenClaw auth-profiles 有 key
    mocked.getApiKey.mockResolvedValue(null);
    mocked.getProviderApiKeyFromOpenClaw.mockResolvedValue('sk-from-auth-profiles');
    mocked.buildConfigFiles.mockReturnValue([{ target: 'claude-settings', content: '{}' }]);
    mocked.writeConfigFiles.mockResolvedValue({ ok: true });
    const result = await writeConfigFilesHandler(makeRequest({ toolId: 'claude-code', providerId: 'custom-customc3' }));
    expect(result.data.success).toBe(true);
    expect(mocked.getProviderApiKeyFromOpenClaw).toHaveBeenCalledWith('custom-customc3');
  });

  it('yuanx store 有 key 时不触发 OpenClaw 回退（优先既有存储）', async () => {
    mockBinaryPreferenceStore.getToolStates.mockResolvedValue({ 'claude-code': { providers: { p1: { modelId: 'claude-3' } }, current: 'p1', installStatus: 'installed' } });
    mocked.getProviderService.mockReturnValue({
      getAccount: jest.fn().mockResolvedValue({ id: 'p1', label: 'P', baseUrl: 'https://x', model: 'm1' }),
      listAccounts: jest.fn().mockResolvedValue([]),
    });
    mocked.getApiKey.mockResolvedValue('sk-from-store');
    mocked.buildConfigFiles.mockReturnValue([{ target: 'claude-settings', content: '{}' }]);
    mocked.writeConfigFiles.mockResolvedValue({ ok: true });
    const result = await writeConfigFilesHandler(makeRequest({ toolId: 'claude-code', providerId: 'p1' }));
    expect(result.data.success).toBe(true);
    expect(mocked.getProviderApiKeyFromOpenClaw).not.toHaveBeenCalled();
  });

  it('无文件配置型工具返回失败', async () => {
    const result = await writeConfigFilesHandler(makeRequest({ toolId: 'qoder-cli', providerId: 'p1' }));
    expect(result.data.success).toBe(false);
  });

  it('写事务失败返回 message', async () => {
    // info store 需含模型选择（modelId），否则流程会在空模型校验处提前返回
    mockBinaryPreferenceStore.getToolStates.mockResolvedValue({ 'claude-code': { providers: { p1: { modelId: 'claude-3' } }, current: 'p1', installStatus: 'installed' } });
    mocked.getProviderService.mockReturnValue({
      getAccount: jest.fn().mockResolvedValue({ id: 'p1', label: 'P', baseUrl: '', model: '' }),
      listAccounts: jest.fn().mockResolvedValue([]),
    });
    mocked.getApiKey.mockResolvedValue('sk');
    mocked.buildConfigFiles.mockReturnValue([]);
    mocked.writeConfigFiles.mockResolvedValue({ ok: false, message: '目标路径非法' });
    const result = await writeConfigFilesHandler(makeRequest({ toolId: 'claude-code', providerId: 'p1' }));
    expect(result.data.success).toBe(false);
    expect(result.data.message).toBe('目标路径非法');
  });

  it('网关模式写入：resolved 用网关地址/key，model 转地址格式', async () => {
    mockBinaryPreferenceStore.getToolStates.mockResolvedValue({ 'claude-code': { providers: { p1: { modelId: 'claude-3' } }, current: 'p1', installStatus: 'installed' } });
    mocked.getProviderService.mockReturnValue({
      getAccount: jest.fn().mockResolvedValue({ id: 'p1', label: 'P', baseUrl: 'https://real.example', model: 'm1' }),
      listAccounts: jest.fn().mockResolvedValue([]),
    });
    mocked.getApiKey.mockResolvedValue('sk-real');
    mockGatewayRuntime.mockResolvedValue({ baseUrl: 'http://127.0.0.1:9100', apiKey: 'gw-key' });
    mocked.buildConfigFiles.mockReturnValue([{ target: 'claude-settings', content: '{}' }]);
    mocked.writeConfigFiles.mockResolvedValue({ ok: true });
    const result = await writeConfigFilesHandler(makeRequest({ toolId: 'claude-code', providerId: 'p1', gateway: true }));
    expect(result.data.success).toBe(true);
    const ctx = mocked.buildConfigFiles.mock.calls[0][0];
    expect(ctx.resolved).toEqual({ apiKey: 'gw-key', baseUrl: 'http://127.0.0.1:9100', model: 'p1:m1' });
  });

  it('网关模式但缺少 providerId 返回失败', async () => {
    const result = await writeConfigFilesHandler(makeRequest({ toolId: 'claude-code', gateway: true }));
    expect(result.data.success).toBe(false);
    expect(mocked.writeConfigFiles).not.toHaveBeenCalled();
  });

  it('已配置网关写入：按网关 id 与裸模型解析连接，不依赖底层供应商账户', async () => {
    mockConfiguredGatewayRuntime.mockReturnValue({
      gatewayId: 'g1',
      gatewayName: 'Local G1',
      baseUrl: 'http://127.0.0.1:23400',
      apiKey: 'lgw-key',
      protocol: 'anthropic-messages',
      providerProtocol: 'anthropic-messages',
      providerId: 'provider-a',
      providerLabel: 'A',
      modelId: 'glm-5',
      modelLabel: 'GLM-5',
      running: true,
    });
    mocked.buildConfigFiles.mockReturnValue([{ target: 'claude-settings', content: '{}' }]);
    mocked.writeConfigFiles.mockResolvedValue({ ok: true });
    const result = await writeConfigFilesHandler(
      makeRequest({
        toolId: 'claude-code',
        gateway: true,
        gatewaySource: 'configured',
        gatewayId: 'g1',
        gatewayModelId: 'glm-5',
      }),
    );
    expect(result.data.success).toBe(true);
    expect(mocked.getProviderService).not.toHaveBeenCalled();
    const ctx = mocked.buildConfigFiles.mock.calls[0][0];
    expect(ctx.resolved).toEqual(
      expect.objectContaining({
        apiKey: 'lgw-key',
        baseUrl: 'http://127.0.0.1:23400',
        // info 写地址型模型（providerId:modelId）：body.model 即供应商锁定路由
        model: 'provider-a:glm-5',
      }),
    );
    expect(ctx.apiProtocol).toBe('anthropic-messages');
    expect(ctx.gateway).toBe(true);
  });

  it('已配置网关未运行返回失败且不写盘', async () => {
    mockConfiguredGatewayRuntime.mockReturnValue(null);
    const result = await writeConfigFilesHandler(
      makeRequest({
        toolId: 'claude-code',
        gateway: true,
        gatewaySource: 'configured',
        gatewayId: 'g1',
        gatewayModelId: 'glm-5',
      }),
    );
    expect(result.data.success).toBe(false);
    expect(result.data.message).toContain('网关未运行');
    expect(mocked.writeConfigFiles).not.toHaveBeenCalled();
  });

  it('显式 model 为目录 id（provider/model）时剥离前缀再写盘', async () => {
    mockBinaryPreferenceStore.getToolStates.mockResolvedValue({ 'claude-code': { providers: { p1: { modelId: 'p1/claude-sonnet-4-5' } }, current: 'p1', installStatus: 'installed' } });
    mocked.getProviderService.mockReturnValue({
      getAccount: jest.fn().mockResolvedValue({ id: 'p1', label: 'P', baseUrl: 'https://x', model: 'm1' }),
      listAccounts: jest.fn().mockResolvedValue([]),
    });
    mocked.getApiKey.mockResolvedValue('sk');
    mocked.buildConfigFiles.mockReturnValue([{ target: 'claude-settings', content: '{}' }]);
    mocked.writeConfigFiles.mockResolvedValue({ ok: true });
    const result = await writeConfigFilesHandler(makeRequest({ toolId: 'claude-code', providerId: 'p1', model: 'p1/claude-sonnet-4-5' }));
    expect(result.data.success).toBe(true);
    const ctx = mocked.buildConfigFiles.mock.calls[0][0];
    expect(ctx.resolved.model).toBe('claude-sonnet-4-5');
  });

  it('网关模式目录 id 剥离前缀后拼地址，不产生双重前缀', async () => {
    mockBinaryPreferenceStore.getToolStates.mockResolvedValue({ 'claude-code': { providers: { p1: { modelId: 'p1/claude-sonnet-4-5' } }, current: 'p1', installStatus: 'installed' } });
    mocked.getProviderService.mockReturnValue({
      getAccount: jest.fn().mockResolvedValue({ id: 'p1', label: 'P', baseUrl: 'https://real.example', model: 'm1' }),
      listAccounts: jest.fn().mockResolvedValue([]),
    });
    mocked.getApiKey.mockResolvedValue('sk-real');
    mockGatewayRuntime.mockResolvedValue({ baseUrl: 'http://127.0.0.1:9100', apiKey: 'gw-key' });
    mocked.buildConfigFiles.mockReturnValue([{ target: 'claude-settings', content: '{}' }]);
    mocked.writeConfigFiles.mockResolvedValue({ ok: true });
    const result = await writeConfigFilesHandler(makeRequest({ toolId: 'claude-code', providerId: 'p1', gateway: true, model: 'p1/claude-sonnet-4-5' }));
    expect(result.data.success).toBe(true);
    const ctx = mocked.buildConfigFiles.mock.calls[0][0];
    expect(ctx.resolved.model).toBe('p1:claude-sonnet-4-5');
  });

  it('网关模式写盘 fallbackModels 转地址格式', async () => {
    mockBinaryPreferenceStore.getToolStates.mockResolvedValue({ 'claude-code': { providers: { p1: { modelId: 'claude-3' } }, current: 'p1', installStatus: 'installed' } });
    mocked.getProviderService.mockReturnValue({
      getAccount: jest.fn().mockResolvedValue({ id: 'p1', label: 'P', baseUrl: 'https://real.example', model: 'm1', fallbackModels: ['alt-1', 'alt-2'] }),
      listAccounts: jest.fn().mockResolvedValue([]),
    });
    mocked.getApiKey.mockResolvedValue('sk-real');
    mockGatewayRuntime.mockResolvedValue({ baseUrl: 'http://127.0.0.1:9100', apiKey: 'gw-key' });
    mocked.buildConfigFiles.mockReturnValue([{ target: 'claude-settings', content: '{}' }]);
    mocked.writeConfigFiles.mockResolvedValue({ ok: true });
    const result = await writeConfigFilesHandler(makeRequest({ toolId: 'claude-code', providerId: 'p1', gateway: true }));
    expect(result.data.success).toBe(true);
    const ctx = mocked.buildConfigFiles.mock.calls[0][0];
    // info 网关按 providerId:apiModelId 路由，备用模型同样转地址格式
    expect(ctx.resolved.fallbackModels).toEqual(['p1:alt-1', 'p1:alt-2']);
  });

  it('store modelId 为目录 id 时剥离前缀后写盘', async () => {
    mockBinaryPreferenceStore.getToolStates.mockResolvedValue({ 'claude-code': { providers: { p1: { modelId: 'p1/claude-3' } }, current: 'p1', installStatus: 'installed' } });
    mocked.getProviderService.mockReturnValue({
      getAccount: jest.fn().mockResolvedValue({ id: 'p1', label: 'P', baseUrl: 'https://x', model: '' }),
      listAccounts: jest.fn().mockResolvedValue([]),
    });
    mocked.getApiKey.mockResolvedValue('sk');
    mocked.buildConfigFiles.mockReturnValue([{ target: 'claude-settings', content: '{}' }]);
    mocked.writeConfigFiles.mockResolvedValue({ ok: true });
    const result = await writeConfigFilesHandler(makeRequest({ toolId: 'claude-code', providerId: 'p1' }));
    expect(result.data.success).toBe(true);
    const ctx = mocked.buildConfigFiles.mock.calls[0][0];
    expect(ctx.resolved.model).toBe('claude-3');
  });

  it('own-login 写入：调用 buildOwnLoginFiles 并跳过凭证解析', async () => {
    mockBinaryPreferenceStore.getToolStates.mockResolvedValue({});
    mocked.buildOwnLoginFiles.mockReturnValue([{ target: 'claude-settings', content: '{}' }]);
    mocked.writeConfigFiles.mockResolvedValue({ ok: true });
    const result = await writeConfigFilesHandler(
      makeRequest({ toolId: 'claude-code', ownLogin: true, config: { effortLevel: 'high' } }),
    );
    expect(result.data.success).toBe(true);
    expect(mocked.getProviderService).not.toHaveBeenCalled();
    expect(mocked.getApiKey).not.toHaveBeenCalled();
    expect(mocked.buildOwnLoginFiles).toHaveBeenCalled();
  });

  it('own-login 写事务失败返回 message', async () => {
    mockBinaryPreferenceStore.getToolStates.mockResolvedValue({});
    mocked.buildOwnLoginFiles.mockReturnValue([{ target: 'claude-settings', content: '{}' }]);
    mocked.writeConfigFiles.mockResolvedValue({ ok: false, message: 'own-login 写入失败' });
    const result = await writeConfigFilesHandler(makeRequest({ toolId: 'claude-code', ownLogin: true }));
    expect(result.data.success).toBe(false);
    expect(result.data.message).toBe('own-login 写入失败');
  });

  it('Hermes 写入经 writeHermesConfigFiles 路由（与 Dashboard 启停互斥，不走全局写队列）', async () => {
    mockBinaryPreferenceStore.getToolStates.mockResolvedValue({ hermes: { providers: { p1: { modelId: 'hermes-3' } }, current: 'p1', installStatus: 'installed' } });
    mocked.getProviderService.mockReturnValue({
      getAccount: jest.fn().mockResolvedValue({ id: 'p1', label: 'P', baseUrl: 'https://x', model: 'm1' }),
      listAccounts: jest.fn().mockResolvedValue([]),
    });
    mocked.getApiKey.mockResolvedValue('sk');
    mocked.buildConfigFiles.mockReturnValue([
      { target: 'hermes-config', content: 'x' },
      { target: 'hermes-env', content: 'y' },
    ]);
    mocked.writeHermesConfigFiles.mockResolvedValue({ ok: true });
    const result = await writeConfigFilesHandler(makeRequest({ toolId: 'hermes', providerId: 'p1' }));
    expect(result.data.success).toBe(true);
    // info Hermes 配置写盘必须经互斥入口，直接断言调用方与入参
    expect(mocked.writeHermesConfigFiles).toHaveBeenCalledTimes(1);
    expect(mocked.writeHermesConfigFiles).toHaveBeenCalledWith([
      { target: 'hermes-config', content: 'x' },
      { target: 'hermes-env', content: 'y' },
    ]);
    expect(mocked.writeConfigFiles).not.toHaveBeenCalled();
  });
});

describe('readConfigFilesHandler / clearConfigHandler', () => {
  it('读取磁盘已生成配置并映射 target 列表', async () => {
    mocked.readAllConfigFiles.mockResolvedValue({ 'claude-settings': '{"x":1}' });
    const result = await readConfigFilesHandler(makeRequest({ toolId: 'claude-code' }));
    expect(result.data.files).toEqual([{ target: 'claude-settings', content: '{"x":1}' }]);
  });

  it('无文件配置型工具读取返回空列表', async () => {
    const result = await readConfigFilesHandler(makeRequest({ toolId: 'qoder-cli' }));
    expect(result.data.files).toEqual([]);
  });

  it('清除受管配置并写回', async () => {
    mocked.readAllConfigFiles.mockResolvedValue({ 'claude-settings': '{"env":{}}' });
    mocked.clearConfigFiles.mockReturnValue([{ target: 'claude-settings', content: '{}' }]);
    mocked.writeConfigFiles.mockResolvedValue({ ok: true });
    const result = await clearConfigHandler(makeRequest({ toolId: 'claude-code' }));
    expect(result.data.success).toBe(true);
    expect(mocked.clearConfigFiles).toHaveBeenCalled();
    expect(mocked.writeConfigFiles).toHaveBeenCalledWith('claude-code', [{ target: 'claude-settings', content: '{}' }]);
  });

  it('无受管键可清除时直接成功', async () => {
    mocked.readAllConfigFiles.mockResolvedValue({ 'claude-settings': '{}' });
    mocked.clearConfigFiles.mockReturnValue([]);
    const result = await clearConfigHandler(makeRequest({ toolId: 'claude-code' }));
    expect(result.data.success).toBe(true);
    expect(mocked.writeConfigFiles).not.toHaveBeenCalled();
  });

  it('Hermes 清除经 writeHermesConfigFiles 路由（与 Dashboard 启停互斥）', async () => {
    mocked.readAllConfigFiles.mockResolvedValue({ 'hermes-config': 'x', 'hermes-env': 'y' });
    mocked.clearConfigFiles.mockReturnValue([{ target: 'hermes-config', content: '{}' }]);
    mocked.writeHermesConfigFiles.mockResolvedValue({ ok: true });
    const result = await clearConfigHandler(makeRequest({ toolId: 'hermes' }));
    expect(result.data.success).toBe(true);
    expect(mocked.writeHermesConfigFiles).toHaveBeenCalledTimes(1);
    expect(mocked.writeConfigFiles).not.toHaveBeenCalled();
  });
});

describe('getConnectionHandler 连接对账', () => {
  it('非文件配置工具（antigravity-cli）matches 为 null', async () => {
    mockBinaryPreferenceStore.getToolStates.mockResolvedValue({
      'antigravity-cli': {
        providers: {
          'yuan:api-gateway': {
            modelId: 'gemini-2.5-flash',
            config: { gatewayProviderId: 'p1' },
          },
        },
        current: 'yuan:api-gateway',
        installStatus: 'installed',
      },
    });
    const result = await getConnectionHandler(makeRequest({ toolId: 'antigravity-cli' }));
    expect(result.data.matches).toBeNull();
  });

  it('网关模式：磁盘地址与面板合成地址一致时 matches 为 true', async () => {
    mockBinaryPreferenceStore.getToolStates.mockResolvedValue({
      'claude-code': {
        providers: {
          'yuan:api-gateway': {
            modelId: 'claude-sonnet-4',
            config: { gatewayProviderId: 'p1' },
          },
        },
        current: 'yuan:api-gateway',
        installStatus: 'installed',
      },
    });
    mocked.getProviderService.mockReturnValue({
      getAccount: jest.fn().mockResolvedValue({ id: 'p1', label: 'P', baseUrl: 'https://real.example', model: 'claude-sonnet-4' }),
      listAccounts: jest.fn().mockResolvedValue([]),
    });
    mocked.getApiKey.mockResolvedValue('sk');
    mocked.readAllConfigFiles.mockResolvedValue({
      'claude-settings': JSON.stringify({
        env: { ANTHROPIC_BASE_URL: 'http://127.0.0.1:9100', ANTHROPIC_MODEL: 'p1:claude-sonnet-4' },
      }),
    });
    const result = await getConnectionHandler(makeRequest({ toolId: 'claude-code' }));
    expect(result.data.matches).toBe(true);
    expect(result.data.current?.model).toBe('p1:claude-sonnet-4');
  });

  it('非网关模式：磁盘模型与所选裸模型不一致时 matches 为 false', async () => {
    mockBinaryPreferenceStore.getToolStates.mockResolvedValue({
      'claude-code': {
        providers: { p1: { modelId: 'claude-sonnet-4' } },
        current: 'p1',
        installStatus: 'installed',
      },
    });
    mocked.getProviderService.mockReturnValue({
      getAccount: jest.fn().mockResolvedValue({ id: 'p1', label: 'P', baseUrl: 'https://real.example', model: 'claude-sonnet-4' }),
      listAccounts: jest.fn().mockResolvedValue([]),
    });
    mocked.getApiKey.mockResolvedValue('sk');
    mocked.readAllConfigFiles.mockResolvedValue({
      'claude-settings': JSON.stringify({
        env: { ANTHROPIC_BASE_URL: 'https://real.example', ANTHROPIC_MODEL: 'other-model' },
      }),
    });
    const result = await getConnectionHandler(makeRequest({ toolId: 'claude-code' }));
    expect(result.data.matches).toBe(false);
    expect(result.data.onDisk?.model).toBe('other-model');
  });

  it('无当前供应商或 own-login 时 matches 为 null', async () => {
    mockBinaryPreferenceStore.getToolStates.mockResolvedValue({
      'claude-code': { providers: {}, current: null, installStatus: 'installed' },
    });
    const result = await getConnectionHandler(makeRequest({ toolId: 'claude-code' }));
    expect(result.data.matches).toBeNull();
  });

  it('非文件配置工具（qoder-cli）matches 为 null', async () => {
    const result = await getConnectionHandler(makeRequest({ toolId: 'qoder-cli' }));
    expect(result.data.matches).toBeNull();
  });
});

// info 网关覆盖单元测试（直接调用共享运行时，锁定 fallbackModels 透传契约）
describe('applyGatewayOverride', () => {
  it('applyGatewayOverride 透传 fallbackModels', () => {
    const resolved = {
      apiKey: 'sk-real', baseUrl: 'https://api.example.com', model: 'main-model',
      providerName: 'prov', fallbackModels: ['alt-1', 'alt-2'],
    };
    const out = applyGatewayOverride(
      resolved as never,
      { baseUrl: 'http://127.0.0.1:1', apiKey: 'gw' },
      'prov-id',
    );
    expect(out.fallbackModels).toEqual(['alt-1', 'alt-2']);
  });
});

// info ACP 驱动复用入口：providerId 结构化写盘 + 可选 enable 语义 current 联动
describe('writeForProvider', () => {
  // info 复用结构化写盘链路的最小 mock 预置（provider 解析 + 写盘成功）
  const mockProviderWrite = (): void => {
    mockBinaryPreferenceStore.getToolStates.mockResolvedValue({ 'claude-code': { providers: { p1: { modelId: 'claude-3' } }, current: null, installStatus: 'installed' } });
    mocked.getProviderService.mockReturnValue({
      getAccount: jest.fn().mockResolvedValue({ id: 'p1', label: 'P', baseUrl: 'https://x', model: 'm1' }),
      listAccounts: jest.fn().mockResolvedValue([]),
    });
    mocked.getApiKey.mockResolvedValue('sk');
    mocked.buildConfigFiles.mockReturnValue([{ target: 'claude-settings', content: '{}' }]);
    mocked.writeConfigFiles.mockResolvedValue({ ok: true });
  };

  it('写盘成功且 updateCurrent 时更新工具 current 提供商', async () => {
    mockProviderWrite();
    const result = await writeForProvider({ toolId: 'claude-code', providerId: 'p1', updateCurrent: true });
    expect(result.ok).toBe(true);
    expect(mocked.writeConfigFiles).toHaveBeenCalledWith('claude-code', [{ target: 'claude-settings', content: '{}' }]);
    // info enable 语义仅改 current，保留其余工具状态字段
    expect(mockBinaryPreferenceStore.setToolState).toHaveBeenCalledWith(
      'claude-code',
      expect.objectContaining({ current: 'p1', installStatus: 'installed' }),
    );
  });

  it('默认不更新 current（面板路径语义不变）', async () => {
    mockProviderWrite();
    const result = await writeForProvider({ toolId: 'claude-code', providerId: 'p1' });
    expect(result.ok).toBe(true);
    expect(mocked.writeConfigFiles).toHaveBeenCalledTimes(1);
    expect(mockBinaryPreferenceStore.setToolState).not.toHaveBeenCalled();
  });

  it('provider 未配置 API Key 返回失败且不写盘', async () => {
    mockProviderWrite();
    mocked.getApiKey.mockResolvedValue(null);
    const result = await writeForProvider({ toolId: 'claude-code', providerId: 'p1' });
    expect(result.ok).toBe(false);
    expect(mocked.writeConfigFiles).not.toHaveBeenCalled();
  });
});
