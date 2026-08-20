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

jest.mock('../../../../openclaw/services/providers/provider-service', () => ({
  getProviderService: jest.fn(),
}));

jest.mock('../../../../openclaw/utils/secure-storage', () => ({
  getApiKey: jest.fn(),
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
  ...overrides,
});

jest.mock('../../../../../../shared/data/presets/codeCliTools', () => ({
  CODE_CLI_TOOL_PRESET_MAP: {
    'claude-code': presetFixture('claude-code', { modelProtocol: 'anthropic-messages', packageName: '@anthropic-ai/claude-code', executable: 'claude' }),
    'openai-codex': presetFixture('openai-codex', { modelProtocol: 'openai-responses', packageName: '@openai/codex', executable: 'codex' }),
    'gemini-cli': presetFixture('gemini-cli', { modelProtocol: 'gemini', packageName: '@google/gemini-cli', executable: 'gemini' }),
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

jest.mock('../../../../aiRuntime/runtimes/claudeCode/settingsBuilder', () => ({
  resolveApiGatewayRuntime: () => mockGatewayRuntime(),
}));

import { getProviderService } from '../../../../openclaw/services/providers/provider-service';
import { getApiKey } from '../../../../openclaw/utils/secure-storage';
import { installPackage, uninstallPackage, getInstalledVersion, getLatestVersion, findDependentPackages, prunePackage, invalidateLatestVersionCache } from '../../../../aiRuntime/codeCli/packageManager';
import { buildConfigFiles, clearConfigFiles, validateExistingConfigsParseable } from '../../../../aiRuntime/codeCli/configBuilders';
import { buildOwnLoginFiles } from '../../../../aiRuntime/codeCli/configOwnLogin';
import { writeConfigFiles, readAllConfigFiles } from '../../../../aiRuntime/codeCli/configWriter';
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

// 构造统一请求体
const makeRequest = <T>(body: T) => ({ requestBody: { body } });

const mocked = {
  getProviderService: getProviderService as jest.Mock,
  getApiKey: getApiKey as jest.Mock,
  installPackage: installPackage as jest.Mock,
  uninstallPackage: uninstallPackage as jest.Mock,
  getInstalledVersion: getInstalledVersion as jest.Mock,
  getLatestVersion: getLatestVersion as jest.Mock,
  findDependentPackages: findDependentPackages as jest.Mock,
  prunePackage: prunePackage as jest.Mock,
  invalidateLatestVersionCache: invalidateLatestVersionCache as jest.Mock,
  buildConfigFiles: buildConfigFiles as jest.Mock,
  clearConfigFiles: clearConfigFiles as jest.Mock,
  validateExistingConfigsParseable: validateExistingConfigsParseable as jest.Mock,
  buildOwnLoginFiles: buildOwnLoginFiles as jest.Mock,
  writeConfigFiles: writeConfigFiles as jest.Mock,
  readAllConfigFiles: readAllConfigFiles as jest.Mock,
  launchTool: launchTool as jest.Mock,
  probeSystemExecutable: probeSystemExecutable as jest.Mock,
  refreshSystemProbe: refreshSystemProbe as jest.Mock,
  getAvailableTerminals: getAvailableTerminals as jest.Mock,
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
  // info 默认判定为托管安装（probe 未命中系统路径），保持既有启动语义
  mocked.probeSystemExecutable.mockResolvedValue(null);
});

describe('getConfigHandler / saveConfigHandler', () => {
  it('获取配置返回 per-tool map', async () => {
    const configs = { 'claude-code': { providers: {}, current: null, installStatus: 'not-installed' } };
    mockStore.getConfigs.mockResolvedValue(configs);
    const result = await getConfigHandler();
    expect(result.data).toEqual(configs);
  });

  it('轻量读取配置仅返回 store 快照，不触发系统探测写回', async () => {
    const configs = { 'claude-code': { providers: {}, current: null, installStatus: 'not-installed' } };
    mockStore.getConfigs.mockResolvedValue(configs);
    const result = await getConfigsLiteHandler();
    expect(result.data).toEqual(configs);
    // info 轻量路径仅读不写（getConfigHandler 会清缓存并可能回填 installed-system 写库）
    expect(mockStore.saveConfigs).not.toHaveBeenCalled();
  });

  it('保存配置全量覆盖并通过写队列', async () => {
    const configs = {};
    const result = await saveConfigHandler(makeRequest(configs));
    expect(result.data.ok).toBe(true);
    expect(mockStore.saveConfigs).toHaveBeenCalledWith(configs);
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
    mockStore.getConfigs.mockResolvedValue(existing);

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
    const saved = mockStore.saveConfigs.mock.calls[0][0]['claude-code'];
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
    mockStore.getConfigs.mockResolvedValue(existing);

    await saveConfigHandler(
      makeRequest({
        'claude-code': { current: 'p2' },
      } as unknown as CodeCliConfigs),
    );

    const saved = mockStore.saveConfigs.mock.calls[0][0]['claude-code'];
    // info 可写字段 current 被新值覆盖，其余保留 store 现值
    expect(saved.current).toBe('p2');
    expect(saved.installStatus).toBe('installed');
    expect(saved.version).toBe('2.0.0');
    expect(saved.providers).toEqual({ p1: { apiKey: 'k1' } });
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
    expect(result.data).toEqual({ apiKey: '****', baseUrl: 'https://x', model: 'm1', providerName: 'Provider1' });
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
    expect(mocked.installPackage).not.toHaveBeenCalled();
    const calls = mockStore.saveConfigs.mock.calls;
    expect(calls[calls.length - 1][0]['claude-code'].installStatus).toBe('installed-system');
  });

  it('系统安装的 CLI 拒绝升级（不产生影子安装）', async () => {
    mockStore.getConfigs.mockResolvedValue({ 'claude-code': { providers: {}, current: null, installStatus: 'installed-system' } });
    const result = await upgradeToolHandler(makeRequest({ toolId: 'claude-code' }));
    expect(result.data.ok).toBe(false);
    expect(result.data.message).toContain('系统安装');
    expect(mocked.installPackage).not.toHaveBeenCalled();
    expect(mocked.getInstalledVersion).not.toHaveBeenCalled();
  });

  it('安装成功回读版本并落库为 installed', async () => {
    mocked.installPackage.mockResolvedValue({ ok: true });
    mocked.getInstalledVersion.mockResolvedValue('2.0.0');
    const result = await installToolHandler(makeRequest({ toolId: 'claude-code' }));
    expect(result.data.ok).toBe(true);
    expect(result.data.version).toBe('2.0.0');
    // info installPackage 双参调用（第 2 参为 preset，透传安装特性）
    expect(mocked.installPackage).toHaveBeenCalledWith('@anthropic-ai/claude-code', expect.objectContaining({ id: 'claude-code' }));
    const calls = mockStore.saveConfigs.mock.calls;
    expect(calls[calls.length - 1][0]['claude-code'].installStatus).toBe('installed');
    expect(calls[calls.length - 1][0]['claude-code'].version).toBe('2.0.0');
  });

  it('安装失败返回错误并落库为 error', async () => {
    mocked.installPackage.mockResolvedValue({ ok: false, message: 'network error' });
    const result = await installToolHandler(makeRequest({ toolId: 'claude-code' }));
    expect(result.data.ok).toBe(false);
    expect(result.data.message).toBe('network error');
    const calls = mockStore.saveConfigs.mock.calls;
    expect(calls[calls.length - 1][0]['claude-code'].installStatus).toBe('error');
  });

  it('保存中间态失败时 installStatus 回退 error（状态机闭合）', async () => {
    mocked.installPackage.mockResolvedValue({ ok: true });
    // info 首次保存 installing 中间态失败（磁盘满），兜底重试成功
    mockStore.saveConfigs.mockRejectedValueOnce(new Error('disk full'));
    const result = await installToolHandler(makeRequest({ toolId: 'claude-code' }));
    expect(result.data.ok).toBe(false);
    expect(result.data.message).toBe('保存安装状态失败，请检查磁盘空间');
    // info 兜底重试保存了 error 状态（installStatus 不再永久卡在 installing）
    expect(mockStore.saveConfigs).toHaveBeenCalledTimes(2);
    const calls = mockStore.saveConfigs.mock.calls;
    expect(calls[calls.length - 1][0]['claude-code'].installStatus).toBe('error');
    // info 中间态保存失败后不继续执行安装
    expect(mocked.installPackage).not.toHaveBeenCalled();
  });

  it('升级复用安装编排并保存中间态与终态', async () => {
    mocked.installPackage.mockResolvedValue({ ok: true });
    mocked.getInstalledVersion.mockResolvedValue('3.0.0');
    // info prune 为异步过程，默认解析 undefined（调用 .catch 需要返回 Promise）
    mocked.prunePackage.mockResolvedValue(undefined);
    const result = await upgradeToolHandler(makeRequest({ toolId: 'claude-code' }));
    expect(result.data.ok).toBe(true);
    // 同一 configs 对象引用被多次保存，终态为 installed（保存次数 = 中间态 + 终态）
    expect(mockStore.saveConfigs).toHaveBeenCalledTimes(2);
    const calls = mockStore.saveConfigs.mock.calls;
    expect(calls[calls.length - 1][0]['claude-code'].installStatus).toBe('installed');
    // info 升级成功后清理废弃旧版本（mise prune，透传 preset 适配后端）
    expect(mocked.prunePackage).toHaveBeenCalledWith(
      '@anthropic-ai/claude-code',
      expect.objectContaining({ id: 'claude-code' }),
    );
  });

  it('升级后 prune 失败不影响升级结果（尽力而为）', async () => {
    mocked.installPackage.mockResolvedValue({ ok: true });
    mocked.getInstalledVersion.mockResolvedValue('3.0.0');
    mocked.prunePackage.mockRejectedValue(new Error('prune failed'));
    const result = await upgradeToolHandler(makeRequest({ toolId: 'claude-code' }));
    expect(result.data.ok).toBe(true);
  });

  it('移除工具卸载并重置状态', async () => {
    mockStore.getConfigs.mockResolvedValue({ 'claude-code': { providers: { p1: {} }, current: 'p1', installStatus: 'installed' } });
    mocked.findDependentPackages.mockResolvedValue([]);
    mocked.uninstallPackage.mockResolvedValue({ ok: true });
    // info 卸载后验证：探测不到可执行文件视为清理完成（对齐原版 cleanup 语义）
    mocked.getInstalledVersion.mockResolvedValue(null);
    const result = await removeToolHandler(makeRequest({ toolId: 'claude-code' }));
    expect(result.data.ok).toBe(true);
    expect(mocked.findDependentPackages).toHaveBeenCalledWith('@anthropic-ai/claude-code');
    expect(mocked.uninstallPackage).toHaveBeenCalledWith(
      '@anthropic-ai/claude-code',
      expect.objectContaining({ id: 'claude-code' }),
    );
    const calls = mockStore.saveConfigs.mock.calls;
    expect(calls[calls.length - 1][0]['claude-code'].installStatus).toBe('not-installed');
  });

  it('移除工具预检失败（mise 不可读）时拒绝卸载，不执行卸载命令', async () => {
    mockStore.getConfigs.mockResolvedValue({ 'claude-code': { providers: {}, current: null, installStatus: 'installed' } });
    mocked.findDependentPackages.mockRejectedValue(new Error('mise is broken'));
    const result = await removeToolHandler(makeRequest({ toolId: 'claude-code' }));
    expect(result.data.ok).toBe(false);
    expect(result.data.message).toContain('已阻止卸载');
    expect(mocked.uninstallPackage).not.toHaveBeenCalled();
    expect(mocked.getInstalledVersion).not.toHaveBeenCalled();
  });

  it('移除工具存在依赖牵连时拒绝卸载（dependency_blocked）', async () => {
    mockStore.getConfigs.mockResolvedValue({ 'claude-code': { providers: {}, current: null, installStatus: 'installed' } });
    mocked.findDependentPackages.mockResolvedValue(['@openai/codex']);
    const result = await removeToolHandler(makeRequest({ toolId: 'claude-code' }));
    expect(result.data.ok).toBe(false);
    expect(result.data.message).toContain('无法安全卸载');
    expect(mocked.uninstallPackage).not.toHaveBeenCalled();
  });

  it('未知工具安装返回错误', async () => {
    const result = await installToolHandler(makeRequest({ toolId: 'unknown' }));
    expect(result.data.ok).toBe(false);
  });
});

describe('checkVersionHandler / getLatestVersionHandler', () => {
  it('返回已安装版本', async () => {
    mocked.getInstalledVersion.mockResolvedValue('1.2.3');
    const result = await checkVersionHandler(makeRequest({ toolId: 'claude-code' }));
    expect(result.data.version).toBe('1.2.3');
  });

  it('返回 npm 最新版本', async () => {
    mocked.getLatestVersion.mockResolvedValue('9.9.9');
    const result = await getLatestVersionHandler(makeRequest({ toolId: 'claude-code' }));
    expect(result.data.version).toBe('9.9.9');
    // info getLatestVersion 双参调用（第 2 参为 preset，透传 prerelease 查询特性）
    expect(mocked.getLatestVersion).toHaveBeenCalledWith('@anthropic-ai/claude-code', expect.objectContaining({ id: 'claude-code' }));
  });

  it('未知工具版本返回 null', async () => {
    const result = await checkVersionHandler(makeRequest({ toolId: 'unknown' }));
    expect(result.data.version).toBeNull();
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
    mockStore.getConfigs.mockResolvedValue({ 'claude-code': { providers: {}, current: null, installStatus: 'installed' } });
    mocked.getInstalledVersion.mockResolvedValue('1.2.3');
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
    mockStore.getConfigs.mockResolvedValue({ 'claude-code': { providers: { p1: {} }, current: 'p1', installStatus: 'not-installed' } });
    // info 首次探测 null 视为未装触发安装；安装后回读版本成功（对齐安装后验证产物语义）
    mocked.getInstalledVersion.mockResolvedValueOnce(null).mockResolvedValue('2.0.0');
    mocked.installPackage.mockResolvedValue({ ok: true });
    mocked.launchTool.mockResolvedValue({ success: true });
    // info 启动分支走 store current 解析 provider（非网关分支要求 provider + model）
    mockResolvedProvider();
    const input = { toolId: 'claude-code', executable: 'claude', directory: '/work', terminal: 'CMD' };
    const result = await launchToolHandler(makeRequest(input));
    expect(result.data.success).toBe(true);
    // info 先安装后拉起，安装后再次探测回读版本；installPackage 双参调用（preset 透传安装特性）
    expect(mocked.installPackage).toHaveBeenCalledWith('@anthropic-ai/claude-code', expect.objectContaining({ id: 'claude-code' }));
    expect(mocked.launchTool).toHaveBeenCalled();
  });

  it('未安装且安装失败时返回失败不拉起', async () => {
    mockStore.getConfigs.mockResolvedValue({ 'claude-code': { providers: {}, current: null, installStatus: 'not-installed' } });
    mocked.getInstalledVersion.mockResolvedValue(null);
    mocked.installPackage.mockResolvedValue({ ok: false, message: 'npm registry 超时' });
    const input = { toolId: 'claude-code', executable: 'claude', directory: '/work', terminal: 'CMD' };
    const result = await launchToolHandler(makeRequest(input));
    expect(result.data.success).toBe(false);
    expect(result.data.message).toContain('安装失败');
    expect(mocked.launchTool).not.toHaveBeenCalled();
  });

  it('已安装时跳过安装直接拉起', async () => {
    mockStore.getConfigs.mockResolvedValue({ 'claude-code': { providers: { p1: {} }, current: 'p1', installStatus: 'installed' } });
    mocked.getInstalledVersion.mockResolvedValue('1.2.3');
    mocked.launchTool.mockResolvedValue({ success: true });
    // info 启动分支走 store current 解析 provider（非网关分支要求 provider + model）
    mockResolvedProvider();
    const input = { toolId: 'claude-code', executable: 'claude', directory: '/work', terminal: 'CMD' };
    const result = await launchToolHandler(makeRequest(input));
    expect(result.data.success).toBe(true);
    expect(mocked.installPackage).not.toHaveBeenCalled();
    expect(mocked.launchTool).toHaveBeenCalled();
  });

  it('探测抛异常但 store 为 installed 时不阻塞直接拉起', async () => {
    mockStore.getConfigs.mockResolvedValue({ 'claude-code': { providers: { p1: {} }, current: 'p1', installStatus: 'installed' } });
    mocked.getInstalledVersion.mockRejectedValueOnce(new Error('spawn 超时'));
    mocked.launchTool.mockResolvedValue({ success: true });
    // info 启动分支走 store current 解析 provider（非网关分支要求 provider + model）
    mockResolvedProvider();
    const input = { toolId: 'claude-code', executable: 'claude', directory: '/work', terminal: 'CMD' };
    const result = await launchToolHandler(makeRequest(input));
    expect(result.data.success).toBe(true);
    expect(mocked.installPackage).not.toHaveBeenCalled();
    expect(mocked.launchTool).toHaveBeenCalled();
  });

  it('探测抛异常且 store 非 installed 时触发安装兜底', async () => {
    mockStore.getConfigs.mockResolvedValue({ 'claude-code': { providers: { p1: {} }, current: 'p1', installStatus: 'not-installed' } });
    // info 仅首次探测 reject（安装后版本回读正常），模拟一次性探测故障
    mocked.getInstalledVersion.mockRejectedValueOnce(new Error('spawn 超时')).mockResolvedValue('2.0.0');
    mocked.installPackage.mockResolvedValue({ ok: true });
    mocked.launchTool.mockResolvedValue({ success: true });
    // info 启动分支走 store current 解析 provider（非网关分支要求 provider + model）
    mockResolvedProvider();
    const input = { toolId: 'claude-code', executable: 'claude', directory: '/work', terminal: 'CMD' };
    const result = await launchToolHandler(makeRequest(input));
    expect(result.data.success).toBe(true);
    expect(mocked.installPackage).toHaveBeenCalled();
  });
});

describe('launchToolHandler', () => {
  it('转发启动结果并注入 env', async () => {
    mockStore.getConfigs.mockResolvedValue({ 'claude-code': { providers: { p1: {} }, current: 'p1', installStatus: 'installed' } });
    mocked.getInstalledVersion.mockResolvedValue('1.2.3');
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
    mockStore.getConfigs.mockResolvedValue({ 'claude-code': { providers: { p1: {} }, current: 'p1', installStatus: 'installed-system' } });
    // info 纯系统安装：托管探测无版本，仅系统 PATH 命中 → source=system
    mocked.getInstalledVersion.mockResolvedValue(null);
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

  it('系统 PATH 已有安装时 loginFlow 同样透传 isSystemInstall=true', async () => {
    mockStore.getConfigs.mockResolvedValue({ 'claude-code': { providers: {}, current: null, installStatus: 'installed-system' } });
    // info 纯系统安装：托管探测无版本，仅系统 PATH 命中 → source=system
    mocked.getInstalledVersion.mockResolvedValue(null);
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
    mockStore.getConfigs.mockResolvedValue({ 'claude-code': { providers: { p1: {} }, current: 'p1', installStatus: 'installed' } });
    // info 托管探测命中版本，即使系统 PATH 也命中，仍判定托管（对齐 availability.source 托管优先）
    mocked.getInstalledVersion.mockResolvedValue('1.2.3');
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
    mockStore.getConfigs.mockResolvedValue({ 'claude-code': { providers: {}, current: 'p1', installStatus: 'installed' } });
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

  it('网关模式启动 gemini：env 强制 v1beta，modelId 为地址格式', async () => {
    mockStore.getConfigs.mockResolvedValue({ 'gemini-cli': { providers: {}, current: 'p1', installStatus: 'installed' } });
    mocked.getProviderService.mockReturnValue({
      getAccount: jest.fn().mockResolvedValue({ id: 'p1', label: 'P', baseUrl: 'https://real.example', model: 'gemini-2.5-pro' }),
      listAccounts: jest.fn().mockResolvedValue([]),
    });
    mocked.getApiKey.mockResolvedValue('sk-real');
    mockGatewayRuntime.mockResolvedValue({ baseUrl: 'http://127.0.0.1:9100', apiKey: 'gw-key' });
    mocked.launchTool.mockResolvedValue({ success: true });
    const input = { toolId: 'gemini-cli', executable: 'gemini', directory: '/work', terminal: 'CMD', providerId: 'p1', gateway: true };
    const result = await launchToolHandler(makeRequest(input));
    expect(result.data.success).toBe(true);
    const [launchInput, env] = mocked.launchTool.mock.calls[0];
    expect(launchInput.modelId).toBe('p1:gemini-2.5-pro');
    expect(env).toEqual(expect.objectContaining({
      GEMINI_API_KEY: 'gw-key',
      GOOGLE_GEMINI_BASE_URL: 'http://127.0.0.1:9100',
      GOOGLE_GENAI_API_VERSION: 'v1beta',
    }));
    expect(env.GEMINI_API_KEY).not.toBe('sk-real');
  });

  it('网关模式启动 gemini 协议账户：modelId 追加哨兵后缀', async () => {
    mockStore.getConfigs.mockResolvedValue({ 'gemini-cli': { providers: {}, current: 'p1', installStatus: 'installed' } });
    mocked.getProviderService.mockReturnValue({
      getAccount: jest.fn().mockResolvedValue({ id: 'p1', label: 'P', baseUrl: 'https://real.example', model: 'gemini-2.5-flash', apiProtocol: 'google-gemini' }),
      listAccounts: jest.fn().mockResolvedValue([]),
    });
    mocked.getApiKey.mockResolvedValue('sk-real');
    mockGatewayRuntime.mockResolvedValue({ baseUrl: 'http://127.0.0.1:9100', apiKey: 'gw-key' });
    mocked.launchTool.mockResolvedValue({ success: true });
    const input = { toolId: 'gemini-cli', executable: 'gemini', directory: '/work', terminal: 'CMD', providerId: 'p1', gateway: true };
    const result = await launchToolHandler(makeRequest(input));
    expect(result.data.success).toBe(true);
    const [launchInput, env] = mocked.launchTool.mock.calls[0];
    // info gemini 协议地址追加哨兵，防 flash 归一化；网关解析侧统一剥离
    expect(launchInput.modelId).toBe('p1:gemini-2.5-flash@yuan');
    expect(env.GEMINI_MODEL).toBe('p1:gemini-2.5-flash@yuan');
  });

  it('网关模式写入 gemini 协议账户：写盘 model 追加哨兵后缀', async () => {
    mockStore.getConfigs.mockResolvedValue({ 'gemini-cli': { providers: { p1: { modelId: 'gemini-2.5-flash' } }, current: 'p1', installStatus: 'installed' } });
    mocked.getProviderService.mockReturnValue({
      getAccount: jest.fn().mockResolvedValue({ id: 'p1', label: 'P', baseUrl: 'https://real.example', model: 'gemini-2.5-flash', apiProtocol: 'google-gemini' }),
      listAccounts: jest.fn().mockResolvedValue([]),
    });
    mocked.getApiKey.mockResolvedValue('sk-real');
    mockGatewayRuntime.mockResolvedValue({ baseUrl: 'http://127.0.0.1:9100', apiKey: 'gw-key' });
    mocked.buildConfigFiles.mockReturnValue([{ target: 'gemini-env', content: '' }]);
    mocked.writeConfigFiles.mockResolvedValue({ ok: true });
    const result = await writeConfigFilesHandler(makeRequest({ toolId: 'gemini-cli', providerId: 'p1', gateway: true }));
    expect(result.data.success).toBe(true);
    // info 写盘侧同为 gemini 协议地址，断言 builders 收到带哨兵的 model
    const ctx = mocked.buildConfigFiles.mock.calls[0][0];
    expect(ctx.resolved.model).toBe('p1:gemini-2.5-flash@yuan');
  });

  it('直连模式启动 gemini：modelId 保持原样，不注入 v1beta', async () => {
    mockStore.getConfigs.mockResolvedValue({ 'gemini-cli': { providers: {}, current: 'p1', installStatus: 'installed' } });
    mocked.getProviderService.mockReturnValue({
      getAccount: jest.fn().mockResolvedValue({ id: 'p1', label: 'P', baseUrl: 'https://api.google.com', model: 'gemini-2.5-pro' }),
      listAccounts: jest.fn().mockResolvedValue([]),
    });
    mocked.getApiKey.mockResolvedValue('sk-real');
    mocked.launchTool.mockResolvedValue({ success: true });
    const input = { toolId: 'gemini-cli', executable: 'gemini', directory: '/work', terminal: 'CMD', providerId: 'p1', modelId: 'gemini-2.5-flash' };
    const result = await launchToolHandler(makeRequest(input));
    expect(result.data.success).toBe(true);
    const [launchInput, env] = mocked.launchTool.mock.calls[0];
    expect(launchInput.modelId).toBe('gemini-2.5-flash');
    expect(env.GOOGLE_GENAI_API_VERSION).toBeUndefined();
  });

  it('直连启动 modelId 为目录 id（provider/model）时剥离前缀再透传', async () => {
    mockStore.getConfigs.mockResolvedValue({ 'claude-code': { providers: {}, current: 'p1', installStatus: 'installed' } });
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
    mockStore.getConfigs.mockResolvedValue({ 'claude-code': { providers: {}, current: 'p1', installStatus: 'installed' } });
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
});

describe('writeConfigFilesHandler', () => {
  it('按 providerId 解析后构建并事务写入', async () => {
    mockStore.getConfigs.mockResolvedValue({ 'claude-code': { providers: { p1: { modelId: 'claude-3' } }, current: 'p1', installStatus: 'installed' } });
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
    mockStore.getConfigs.mockResolvedValue({ 'claude-code': { providers: { p1: { modelId: 'claude-3' } }, current: 'p1', installStatus: 'installed' } });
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

  it('无文件配置型工具返回失败', async () => {
    const result = await writeConfigFilesHandler(makeRequest({ toolId: 'qoder-cli', providerId: 'p1' }));
    expect(result.data.success).toBe(false);
  });

  it('写事务失败返回 message', async () => {
    // info store 需含模型选择（modelId），否则流程会在空模型校验处提前返回
    mockStore.getConfigs.mockResolvedValue({ 'claude-code': { providers: { p1: { modelId: 'claude-3' } }, current: 'p1', installStatus: 'installed' } });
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
    mockStore.getConfigs.mockResolvedValue({ 'claude-code': { providers: { p1: { modelId: 'claude-3' } }, current: 'p1', installStatus: 'installed' } });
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

  it('显式 model 为目录 id（provider/model）时剥离前缀再写盘', async () => {
    mockStore.getConfigs.mockResolvedValue({ 'claude-code': { providers: { p1: { modelId: 'p1/claude-sonnet-4-5' } }, current: 'p1', installStatus: 'installed' } });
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
    mockStore.getConfigs.mockResolvedValue({ 'claude-code': { providers: { p1: { modelId: 'p1/claude-sonnet-4-5' } }, current: 'p1', installStatus: 'installed' } });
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

  it('store modelId 为目录 id 时剥离前缀后写盘', async () => {
    mockStore.getConfigs.mockResolvedValue({ 'claude-code': { providers: { p1: { modelId: 'p1/claude-3' } }, current: 'p1', installStatus: 'installed' } });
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
    mockStore.getConfigs.mockResolvedValue({});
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
    mockStore.getConfigs.mockResolvedValue({});
    mocked.buildOwnLoginFiles.mockReturnValue([{ target: 'claude-settings', content: '{}' }]);
    mocked.writeConfigFiles.mockResolvedValue({ ok: false, message: 'own-login 写入失败' });
    const result = await writeConfigFilesHandler(makeRequest({ toolId: 'claude-code', ownLogin: true }));
    expect(result.data.success).toBe(false);
    expect(result.data.message).toBe('own-login 写入失败');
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
});

describe('getConnectionHandler 连接对账', () => {
  it('网关模式：磁盘地址与面板合成地址一致时 matches 为 true', async () => {
    mockStore.getConfigs.mockResolvedValue({
      'gemini-cli': {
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
    mocked.getProviderService.mockReturnValue({
      getAccount: jest.fn().mockResolvedValue({ id: 'p1', label: 'P', baseUrl: 'https://real.example', model: 'gemini-2.5-flash', apiProtocol: 'google-gemini' }),
      listAccounts: jest.fn().mockResolvedValue([]),
    });
    mocked.getApiKey.mockResolvedValue('sk');
    mocked.readAllConfigFiles.mockResolvedValue({
      'gemini-env': 'GOOGLE_GEMINI_BASE_URL=http://127.0.0.1:9100',
      'gemini-settings': JSON.stringify({ model: { name: 'p1:gemini-2.5-flash@yuan' } }),
    });
    const result = await getConnectionHandler(makeRequest({ toolId: 'gemini-cli' }));
    expect(result.data.matches).toBe(true);
    expect(result.data.current?.model).toBe('p1:gemini-2.5-flash@yuan');
  });

  it('非网关模式：磁盘模型与所选裸模型不一致时 matches 为 false', async () => {
    mockStore.getConfigs.mockResolvedValue({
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
    mockStore.getConfigs.mockResolvedValue({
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
