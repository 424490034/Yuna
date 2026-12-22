/**
 * pluginManagerTool 单测 — dsh plugin_manager 工具 8 action 分派与结果语义。
 *
 * 策略：jest.mock 拦截动态 import 的插件管理服务（PluginManagerService /
 * pluginBundleRowToggle / pluginDshExemptionStore / pluginDshGate），
 * 验证 execute 返回 JSON 的 applied/failed/nextStep 契约。
 */
import { buildPluginManagerToolConfig } from '../pluginManagerTool';

jest.mock('../../plugins/PluginManagerService', () => ({
  getPluginPanelState: jest.fn(),
  scanInstalledPlugins: jest.fn(),
  setPluginEnabled: jest.fn(),
  uninstallPlugin: jest.fn(),
  installFromMarketplace: jest.fn(),
  installPluginFromSourceInput: jest.fn(),
  reloadPluginRuntime: jest.fn(),
  refreshPluginDiscovery: jest.fn(),
}));

jest.mock('../../plugins/pluginBundleRowToggle', () => ({
  listPluginBundleRowViews: jest.fn(),
  setPluginBundleRowDisabled: jest.fn(),
}));

jest.mock('../../plugins/pluginDshExemptionStore', () => ({
  listDshVersionExemptions: jest.fn(),
  setDshVersionExemption: jest.fn(),
}));

jest.mock('../../plugins/pluginDshGate', () => ({
  readHostDshVersionLine: jest.fn(),
}));

import {
  getPluginPanelState,
  scanInstalledPlugins,
  setPluginEnabled,
  uninstallPlugin,
  installFromMarketplace,
  installPluginFromSourceInput,
  reloadPluginRuntime,
  refreshPluginDiscovery,
} from '../../plugins/PluginManagerService';
import {
  listPluginBundleRowViews,
  setPluginBundleRowDisabled,
} from '../../plugins/pluginBundleRowToggle';
import {
  listDshVersionExemptions,
  setDshVersionExemption,
} from '../../plugins/pluginDshExemptionStore';
import { readHostDshVersionLine } from '../../plugins/pluginDshGate';

const mockPanelState = getPluginPanelState as jest.Mock;
const mockScanInstalled = scanInstalledPlugins as jest.Mock;
const mockSetEnabled = setPluginEnabled as jest.Mock;
const mockUninstall = uninstallPlugin as jest.Mock;
const mockInstall = installFromMarketplace as jest.Mock;
const mockInstallSource = installPluginFromSourceInput as jest.Mock;
const mockReload = reloadPluginRuntime as jest.Mock;
const mockRefreshDiscovery = refreshPluginDiscovery as jest.Mock;
const mockRowViews = listPluginBundleRowViews as jest.Mock;
const mockRowToggle = setPluginBundleRowDisabled as jest.Mock;
const mockListExemptions = listDshVersionExemptions as jest.Mock;
const mockSetExemption = setDshVersionExemption as jest.Mock;
const mockHostLine = readHostDshVersionLine as jest.Mock;

/** 安装记录夹具 */
function installedRecord(overrides: Partial<Record<string, unknown>> = {}) {
  return {
    pluginName: 'dsh-computer-use',
    id: 'dsh-computer-use@market-a',
    dirName: 'dsh-computer-use',
    version: '0.2.3',
    enabled: true,
    scope: 'user',
    marketplaceName: 'market-a',
    installDir: 'D:\\plugins\\dsh-computer-use',
    ...overrides,
  };
}

beforeEach(() => {
  jest.clearAllMocks();
  mockPanelState.mockResolvedValue({
    installed: [installedRecord()],
    marketplaces: [
      {
        name: 'market-a',
        plugins: [{ name: 'dsh-computer-use' }, { name: '@deepseek-ai/dsh-computer-use' }, { name: 'dsh-pet' }],
      },
    ],
  });
  mockScanInstalled.mockResolvedValue([installedRecord()]);
  mockSetEnabled.mockResolvedValue({ ok: true });
  mockUninstall.mockResolvedValue({ ok: true });
  mockInstall.mockResolvedValue({ ok: true, installDir: 'D:\\plugins\\dsh-computer-use' });
  mockInstallSource.mockResolvedValue({ ok: true });
  mockReload.mockResolvedValue({ ok: true });
  mockRefreshDiscovery.mockResolvedValue({ installed: 1 });
  mockRowViews.mockReturnValue([]);
  mockRowToggle.mockReturnValue({ ok: true });
  mockListExemptions.mockReturnValue({});
  mockSetExemption.mockReturnValue(undefined);
  mockHostLine.mockReturnValue('^0.2.0');
});

describe('plugin_manager list 动作', () => {
  it('list_plugins 返回分页条目与 total', async () => {
    const tool = buildPluginManagerToolConfig();
    const result = JSON.parse(await tool.execute({ action: 'list_plugins', offset: 0, limit: 100 })) as {
      entries: Array<{ name: string; enabled: boolean }>;
      total: number;
    };
    expect(result.entries).toHaveLength(1);
    expect(result.entries[0].name).toBe('dsh-computer-use');
    expect(result.entries[0].enabled).toBe(true);
    expect(result.total).toBe(1);
  });

  it('list_plugins 支持 offset 分页切片', async () => {
    const tool = buildPluginManagerToolConfig();
    const result = JSON.parse(await tool.execute({ action: 'list_plugins', offset: 1, limit: 1 })) as {
      entries: unknown[];
      total: number;
      nextOffset: number;
    };
    expect(result.entries).toHaveLength(0);
    expect(result.total).toBe(1);
    expect(result.nextOffset).toBe(1);
  });

  it('list_bundles 携带 bundle patch 行视图', async () => {
    mockRowViews.mockReturnValue([
      { id: 'row-1', name: 'extra-row', disabled: false, disabledKind: 'user', moduleResolved: true },
    ]);
    const tool = buildPluginManagerToolConfig();
    const result = JSON.parse(await tool.execute({ action: 'list_bundles' })) as {
      entries: Array<{ name: string; rows: Array<{ id: string; disabled: boolean }> }>;
    };
    expect(result.entries[0].rows[0]).toMatchObject({ id: 'row-1', disabled: false });
  });

  it('refresh 重扫清单并返回 applied + 引导 nextStep（不触发热重载）', async () => {
    const tool = buildPluginManagerToolConfig();
    const result = JSON.parse(await tool.execute({ action: 'refresh' })) as {
      application: string;
      installed: number;
      nextStep?: string;
    };
    expect(result.application).toBe('applied');
    expect(result.installed).toBe(1);
    expect(result.nextStep).toContain('list_plugins');
    // info 仅清单刷新：热重载入口不得被调用
    expect(mockReload).not.toHaveBeenCalled();
  });

  it('list_version_exemptions 返回豁免记录', async () => {
    mockListExemptions.mockReturnValue({
      '@deepseek-ai/dsh-pet': { package: '@deepseek-ai/dsh-pet', version: '0.2.3-alpha.3', hostLine: '^0.2.0' },
    });
    const tool = buildPluginManagerToolConfig();
    const result = JSON.parse(await tool.execute({ action: 'list_version_exemptions' })) as {
      entries: Array<{ package: string }>;
      total: number;
    };
    expect(result.total).toBe(1);
    expect(result.entries[0].package).toBe('@deepseek-ai/dsh-pet');
  });
});

describe('plugin_manager set_plugin / set_bundle', () => {
  it('set_plugin 启用命中并返回 applied + nextStep', async () => {
    const tool = buildPluginManagerToolConfig();
    const result = JSON.parse(await tool.execute({ action: 'set_plugin', target: 'dsh-computer-use', enabled: true })) as {
      application: string;
      plugin: string;
      enabled: boolean;
      nextStep: string;
    };
    expect(mockSetEnabled).toHaveBeenCalledWith('D:\\plugins\\dsh-computer-use', true);
    expect(result.application).toBe('applied');
    expect(result.nextStep).toContain('enabled');
  });

  it('set_plugin 未知目标返回 failed', async () => {
    mockScanInstalled.mockResolvedValue([]);
    const tool = buildPluginManagerToolConfig();
    const result = JSON.parse(await tool.execute({ action: 'set_plugin', target: 'no-such' })) as {
      application: string;
      error: string;
    };
    expect(result.application).toBe('failed');
    expect(result.error).toContain('no-such');
  });

  it('set_plugin 服务失败透传 error', async () => {
    mockSetEnabled.mockResolvedValue({ ok: false, error: 'persist-failed' });
    const tool = buildPluginManagerToolConfig();
    const result = JSON.parse(await tool.execute({ action: 'set_plugin', target: 'dsh-computer-use', enabled: false })) as {
      application: string;
      error: string;
    };
    expect(result.application).toBe('failed');
    expect(result.error).toBe('persist-failed');
  });

  it('set_bundle 带 rowId 走行级开关并热重载', async () => {
    const tool = buildPluginManagerToolConfig();
    const result = JSON.parse(
      await tool.execute({ action: 'set_bundle', target: 'dsh-computer-use', rowId: 'row-1', enabled: false }),
    ) as { application: string; rowId: string; disabled: boolean; nextStep: string };
    expect(mockRowToggle).toHaveBeenCalledWith('D:\\plugins\\dsh-computer-use', 'row-1', true);
    expect(mockReload).toHaveBeenCalledWith('D:\\plugins\\dsh-computer-use');
    expect(result.application).toBe('applied');
    expect(result.disabled).toBe(true);
    expect(result.nextStep).toContain('hot-reloaded');
  });

  it('set_bundle 行级开关失败返回 failed（不重载）', async () => {
    mockRowToggle.mockReturnValue({ ok: false, error: 'expression-controlled' });
    const tool = buildPluginManagerToolConfig();
    const result = JSON.parse(
      await tool.execute({ action: 'set_bundle', target: 'dsh-computer-use', rowId: 'row-1', enabled: false }),
    ) as { application: string; error: string };
    expect(mockReload).not.toHaveBeenCalled();
    expect(result.application).toBe('failed');
    expect(result.error).toBe('expression-controlled');
  });

  it('set_bundle 行级保存成功但重载失败时 applied 附重启提示', async () => {
    mockReload.mockResolvedValue({ ok: false, error: 'reload-timeout' });
    const tool = buildPluginManagerToolConfig();
    const result = JSON.parse(
      await tool.execute({ action: 'set_bundle', target: 'dsh-computer-use', rowId: 'row-1', enabled: false }),
    ) as { application: string; nextStep: string };
    expect(result.application).toBe('applied');
    expect(result.nextStep).toContain('reload failed');
  });

  it('set_bundle 无 rowId 等价 set_plugin 启停', async () => {
    const tool = buildPluginManagerToolConfig();
    await tool.execute({ action: 'set_bundle', target: 'dsh-computer-use', enabled: false });
    expect(mockSetEnabled).toHaveBeenCalledWith('D:\\plugins\\dsh-computer-use', false);
    expect(mockRowToggle).not.toHaveBeenCalled();
  });
});

describe('plugin_manager install / remove', () => {
  it('install_bundle 非 scoped 目标拆分 `pluginName@marketplaceName`', async () => {
    const tool = buildPluginManagerToolConfig();
    const result = JSON.parse(
      await tool.execute({ action: 'install_bundle', target: 'dsh-computer-use@market-a' }),
    ) as { application: string; plugin: string; marketplace: string };
    expect(mockInstall).toHaveBeenCalledWith({
      marketplaceName: 'market-a',
      pluginName: 'dsh-computer-use',
      scope: 'user',
      workspaceRoot: null,
    });
    expect(result.application).toBe('applied');
    expect(result.plugin).toBe('dsh-computer-use');
    expect(result.marketplace).toBe('market-a');
  });

  it('install_bundle scoped 名整体处理，市场提示走 registry 参数', async () => {
    const tool = buildPluginManagerToolConfig();
    const result = JSON.parse(
      await tool.execute({
        action: 'install_bundle',
        target: '@deepseek-ai/dsh-computer-use',
        registry: 'market-a',
      }),
    ) as { application: string; plugin: string; marketplace: string };
    expect(mockInstall).toHaveBeenCalledWith({
      marketplaceName: 'market-a',
      pluginName: '@deepseek-ai/dsh-computer-use',
      scope: 'user',
      workspaceRoot: null,
    });
    expect(result.application).toBe('applied');
    expect(result.plugin).toBe('@deepseek-ai/dsh-computer-use');
  });

  it('install_bundle 市场未收录时回退直装源（npm 包名走同一安装管线）', async () => {
    const tool = buildPluginManagerToolConfig();
    const result = JSON.parse(await tool.execute({ action: 'install_bundle', target: 'dsh-orb' })) as {
      application: string;
      source: string;
      plugin: string;
    };
    expect(mockInstall).not.toHaveBeenCalled();
    expect(mockInstallSource).toHaveBeenCalledWith({ sourceInput: 'dsh-orb', scope: 'user' });
    expect(result.application).toBe('applied');
    expect(result.source).toBe('direct');
    expect(result.plugin).toBe('dsh-orb');
  });

  it('install_bundle 未收录的 scoped 包回退直装（target 整体作 sourceInput）', async () => {
    const tool = buildPluginManagerToolConfig();
    await tool.execute({ action: 'install_bundle', target: '@dmh2002/dsh-connect-qoder' });
    expect(mockInstallSource).toHaveBeenCalledWith({
      sourceInput: '@dmh2002/dsh-connect-qoder',
      scope: 'user',
    });
  });

  it('install_bundle 市场未收录且直装失败：返回合并错误与下一步', async () => {
    mockInstallSource.mockResolvedValue({ ok: false, error: 'npm 404 not found' });
    const tool = buildPluginManagerToolConfig();
    const result = JSON.parse(await tool.execute({ action: 'install_bundle', target: 'dsh-ghost' })) as {
      application: string;
      error: string;
      nextStep: string;
    };
    expect(result.application).toBe('failed');
    expect(result.error).toContain('not found in known marketplaces');
    expect(result.error).toContain('npm 404 not found');
    expect(result.nextStep).toContain('package name');
  });

  it('install_bundle 市场命中时不走直装回退', async () => {
    const tool = buildPluginManagerToolConfig();
    await tool.execute({ action: 'install_bundle', target: 'dsh-pet' });
    expect(mockInstall).toHaveBeenCalled();
    expect(mockInstallSource).not.toHaveBeenCalled();
  });

  it('install_bundle 闸门拒绝（requires dsh）附豁免提示', async () => {
    mockInstall.mockResolvedValue({ ok: false, error: 'plugin requires dsh ^0.3.0, host is ^0.2.0' });
    const tool = buildPluginManagerToolConfig();
    const result = JSON.parse(
      await tool.execute({ action: 'install_bundle', target: 'dsh-computer-use@market-a' }),
    ) as { application: string; nextStep: string };
    expect(result.application).toBe('failed');
    expect(result.nextStep).toContain('set_version_exemption');
  });

  it('remove_bundle 真实卸载语义（kept=false）', async () => {
    const tool = buildPluginManagerToolConfig();
    const result = JSON.parse(await tool.execute({ action: 'remove_bundle', target: 'dsh-computer-use' })) as {
      application: string;
      kept: boolean;
    };
    expect(mockUninstall).toHaveBeenCalledWith('D:\\plugins\\dsh-computer-use');
    expect(result.application).toBe('applied');
    expect(result.kept).toBe(false);
  });

  it('remove_bundle 引用保护语义（kept=true）', async () => {
    mockUninstall.mockResolvedValue({ ok: true, kept: true });
    const tool = buildPluginManagerToolConfig();
    const result = JSON.parse(await tool.execute({ action: 'remove_bundle', target: 'dsh-computer-use' })) as {
      kept: boolean;
      nextStep: string;
    };
    expect(result.kept).toBe(true);
    expect(result.nextStep).toContain('kept on disk');
  });
});

describe('plugin_manager set_version_exemption', () => {
  it('acceptRisk 非 true 拒绝登记', async () => {
    const tool = buildPluginManagerToolConfig();
    const result = JSON.parse(
      await tool.execute({ action: 'set_version_exemption', target: '@deepseek-ai/dsh-pet@0.2.3' }),
    ) as { application: string; error: string };
    expect(result.application).toBe('failed');
    expect(mockSetExemption).not.toHaveBeenCalled();
  });

  it('target 缺少 @version 拒绝', async () => {
    const tool = buildPluginManagerToolConfig();
    const result = JSON.parse(
      await tool.execute({ action: 'set_version_exemption', target: 'dsh-pet', acceptRisk: true }),
    ) as { application: string };
    expect(result.application).toBe('failed');
  });

  it('合法 target + acceptRisk=true 登记并回显版线', async () => {
    const tool = buildPluginManagerToolConfig();
    const result = JSON.parse(
      await tool.execute({ action: 'set_version_exemption', target: '@deepseek-ai/dsh-pet@0.2.3-alpha.3', acceptRisk: true }),
    ) as { application: string; pkg: string; version: string; hostLine: string };
    expect(mockSetExemption).toHaveBeenCalledWith('@deepseek-ai/dsh-pet', '0.2.3-alpha.3', '^0.2.0');
    expect(result.application).toBe('applied');
    expect(result.hostLine).toBe('^0.2.0');
  });

  it('runtimeVersion 参数覆盖宿主版线', async () => {
    mockHostLine.mockReturnValue(null);
    const tool = buildPluginManagerToolConfig();
    const result = JSON.parse(
      await tool.execute({
        action: 'set_version_exemption',
        target: 'dsh-pet@0.1.0',
        acceptRisk: true,
        runtimeVersion: '^0.1.0',
      }),
    ) as { application: string; hostLine: string };
    expect(result.application).toBe('applied');
    expect(result.hostLine).toBe('^0.1.0');
  });
});

describe('plugin_manager 异常兜底', () => {
  it('服务抛错时 execute 返回 failed JSON 而非 reject', async () => {
    mockPanelState.mockRejectedValue(new Error('boom'));
    const tool = buildPluginManagerToolConfig();
    const result = JSON.parse(await tool.execute({ action: 'list_plugins' })) as {
      application: string;
      error: string;
    };
    expect(result.application).toBe('failed');
    expect(result.error).toBe('boom');
  });
});
