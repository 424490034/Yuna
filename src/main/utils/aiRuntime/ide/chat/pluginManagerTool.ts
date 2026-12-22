/**
 * pluginManagerTool — IDE 对话模型的 plugin_manager 工具（官方 dsh tool-plugin-manager 同构）。
 *
 * 官方语义：单一工具 + `action` 枚举（list_plugins / list_bundles / refresh /
 * set_plugin / set_bundle / install_bundle / remove_bundle / list_version_exemptions /
 * set_version_exemption）；结果 JSON 序列化返回，变更动作附 nextStep 下一步文案。
 *
 * 内核映射：
 *   - list_plugins → 已安装插件记录（getPluginPanelState.installed）
 *   - list_bundles → 已安装插件 + bundle patch 行视图
 *   - refresh → 强制重扫磁盘插件清单（refreshPluginDiscovery，不热重载）
 *   - set_plugin   → 启停插件（setPluginEnabled，双写+回滚）
 *   - set_bundle   → 启停插件或（携带 rowId 时）改写 bundle patch 行级开关（热重载生效）
 *   - install_bundle → 市场安装（target 支持 `pluginName` / `pluginName@marketplaceName`）；
 *                      市场未收录时自动回退直装源（npm 包名/版本、GitHub、git、本地目录）
 *   - remove_bundle → 卸载（引用保护与真实卸载共用 uninstallPlugin）
 *   - list_version_exemptions → dsh 版本豁免记录
 *   - set_version_exemption → `pkg@version` 登记（acceptRisk 必须显式 true）/ 撤销
 */
import { z } from 'zod';

import { aiLogger } from '../../../logger';

/** 官方 action 枚举 */
const ACTIONS = [
  'list_plugins',
  'list_bundles',
  'refresh',
  'set_plugin',
  'set_bundle',
  'install_bundle',
  'remove_bundle',
  'list_version_exemptions',
  'set_version_exemption',
] as const;

/** 按 pluginName 或 installDir 在安装记录中定位插件 */
async function resolveTarget(
  target: string,
): Promise<{ installDir: string; pluginName: string } | null> {
  const { scanInstalledPlugins } = await import('../plugins/PluginManagerService');
  const installed = await scanInstalledPlugins();
  const normalized = target.trim();
  const hit = installed.find(
    (record) =>
      record.pluginName === normalized ||
      record.dirName === normalized ||
      record.installDir === normalized ||
      record.id === normalized,
  );
  return hit ? { installDir: hit.installDir, pluginName: hit.pluginName } : null;
}

/** 变更结果（官方 withNextStep 同构：结果 + 下一步文案） */
interface MutationResult {
  application: 'applied' | 'failed';
  [key: string]: unknown;
}

/** 附 nextStep 文案（nextStep 可省略） */
function withNextStep(result: MutationResult, nextStep?: string): MutationResult {
  return nextStep ? { ...result, nextStep } : result;
}

/** 变更失败结果 */
function failed(error: string, nextStep?: string): MutationResult {
  return withNextStep({ application: 'failed', error }, nextStep);
}

/** 从市场视图中定位插件所在市场 */
function locateMarket(
  marketplaces: Array<{ name: string; plugins: Array<{ name: string }> }>,
  pluginName: string,
  marketplaceHint?: string,
): string | null {
  if (marketplaceHint) {
    const named = marketplaces.find((market) => market.name === marketplaceHint);
    if (named?.plugins.some((plugin) => plugin.name === pluginName)) {
      return named.name;
    }
    return null;
  }
  const hit = marketplaces.find((market) => market.plugins.some((plugin) => plugin.name === pluginName));
  return hit?.name ?? null;
}

/** plugin_manager 工具入参 schema（官方 tools.ts L91-99 同构） */
const inputSchema = z.object({
  action: z.enum(ACTIONS).describe('The plugin manager action to perform.'),
  /** 动作目标：插件名 / 安装目录 / `pkg@version`（豁免）/ `pluginName@marketplaceName`（安装） */
  target: z.string().trim().min(1).max(300).optional().describe('Target plugin, install dir, or `pkg@version`.'),
  enabled: z.boolean().optional().describe('Desired enabled state for set_plugin/set_bundle.'),
  /** set_bundle 行级开关的行 id（提供时改写 bundle patch 行 disabled 并热重载） */
  rowId: z.string().trim().max(120).optional().describe('Bundle patch row id for row-level switches (set_bundle).'),
  runtimeVersion: z.string().trim().max(60).optional().describe('Host dsh version for exemption bookkeeping.'),
  acceptRisk: z.boolean().optional().describe('Explicit risk acceptance (required true for set_version_exemption).'),
  registry: z.string().trim().max(300).optional().describe('Marketplace name hint for install_bundle.'),
  offset: z.number().int().min(0).max(10000).optional().describe('Pagination offset for list actions.'),
  limit: z.number().int().min(1).max(100).optional().describe('Pagination limit (1-100) for list actions.'),
});

/** plugin_manager 工具执行体（aiTool 配置形态，供 buildIdeToolSet 装配） */
export function buildPluginManagerToolConfig(): {
  description: string;
  inputSchema: typeof inputSchema;
  execute: (input: z.infer<typeof inputSchema>) => Promise<string>;
} {
  return {
    description:
      'Manage IDE plugins from the conversation: discover installed plugins and bundles, ' +
      'enable/disable plugins or bundle rows, install from a marketplace (with direct npm/GitHub/git/local-source fallback ' +
      'when the package is not in any known marketplace), uninstall, ' +
      'and manage dsh version exemptions (accepting crash/data-loss risk explicitly). ' +
      'Mutating actions change the host and may hot-reload the runtime.',
    inputSchema,
    execute: async (input) => {
      try {
        return await runPluginManagerAction(input);
      } catch (error) {
        aiLogger.warn(`[ide-agent] plugin_manager 执行失败: ${error instanceof Error ? error.message : String(error)}`);
        return JSON.stringify(failed(error instanceof Error ? error.message : String(error)));
      }
    },
  };
}

/** 按 action 分派执行 */
async function runPluginManagerAction(input: z.infer<typeof inputSchema>): Promise<string> {
  const {
    PluginManagerService,
    rowToggle,
    exemptions,
  } = {
    PluginManagerService: await import('../plugins/PluginManagerService'),
    rowToggle: await import('../plugins/pluginBundleRowToggle'),
    exemptions: await import('../plugins/pluginDshExemptionStore'),
  };

  switch (input.action) {
    case 'list_plugins': {
      const state = await PluginManagerService.getPluginPanelState();
      const offset = input.offset ?? 0;
      const limit = input.limit ?? 100;
      const entries = state.installed.slice(offset, offset + limit).map((record) => ({
        name: record.pluginName,
        id: record.id,
        dirName: record.dirName,
        version: record.version,
        enabled: record.enabled,
        scope: record.scope,
        marketplace: record.marketplaceName,
        installDir: record.installDir,
      }));
      return JSON.stringify({ entries, total: state.installed.length, nextOffset: offset + entries.length });
    }

    case 'list_bundles': {
      const state = await PluginManagerService.getPluginPanelState();
      const offset = input.offset ?? 0;
      const limit = input.limit ?? 100;
      const page = state.installed.slice(offset, offset + limit);
      const entries = await Promise.all(
        page.map(async (record) => {
          const rows = rowToggle.listPluginBundleRowViews(record.installDir);
          return {
            name: record.pluginName,
            installDir: record.installDir,
            enabled: record.enabled,
            rows: rows.map((row) => ({
              id: row.id,
              name: row.name,
              disabled: row.disabled,
              disabledKind: row.disabledKind,
              moduleResolved: row.moduleResolved,
              moduleAllowed: row.moduleAllowed,
            })),
          };
        }),
      );
      return JSON.stringify({ entries, total: state.installed.length, nextOffset: offset + entries.length });
    }

    case 'set_plugin':
    case 'set_bundle': {
      const target = input.target ?? '';
      const hit = await resolveTarget(target);
      if (!hit) {
        return JSON.stringify(failed(`plugin not found: ${target}`, 'run list_plugins to see installed plugins.'));
      }
      if (input.action === 'set_bundle' && input.rowId) {
        // info 行级开关：改写 bundle patch 行 disabled（官方 override 行语义）+ 热重载生效
        const disabled = input.enabled === false;
        const toggled = rowToggle.setPluginBundleRowDisabled(hit.installDir, input.rowId, disabled);
        if (!toggled.ok) {
          return JSON.stringify(failed(toggled.error ?? 'row-toggle-failed', 'expression-controlled rows cannot be toggled; check list_bundles.'));
        }
        const reloaded = await PluginManagerService.reloadPluginRuntime(hit.installDir);
        if (!reloaded.ok) {
          return JSON.stringify(
            withNextStep({ application: 'applied', rowId: input.rowId, disabled }, `row saved but reload failed (${reloaded.error}); run plugins reload or restart the host.`),
          );
        }
        return JSON.stringify(
          withNextStep({ application: 'applied', rowId: input.rowId, disabled, plugin: hit.pluginName }, 'bundle row switch applied and hot-reloaded.'),
        );
      }
      const enabled = input.enabled !== false;
      const result = await PluginManagerService.setPluginEnabled(hit.installDir, enabled);
      if (!result.ok) {
        return JSON.stringify(failed(result.error ?? 'set-plugin-failed'));
      }
      return JSON.stringify(
        withNextStep({ application: 'applied', plugin: hit.pluginName, enabled }, enabled ? 'plugin enabled (hot-reloaded).' : 'plugin disabled.'),
      );
    }

    case 'install_bundle': {
      const target = input.target ?? '';
      // info target 形态：`pluginName`（全市场检索）或 `pluginName@marketplaceName`；scoped 名（@scope/pkg）按整体处理
      let pluginName = target;
      let marketplaceHint: string | undefined;
      const at = target.indexOf('@', 1);
      if (at > 0 && !target.startsWith('@')) {
        pluginName = target.slice(0, at);
        marketplaceHint = target.slice(at + 1) || undefined;
      }
      const state = await PluginManagerService.getPluginPanelState();
      const marketplaceName = locateMarket(state.marketplaces, pluginName, marketplaceHint ?? input.registry);
      if (!marketplaceName) {
        // info 市场未收录不等于包不可安装：回退直装通道（npm 包名/name@version/GitHub/git/本地目录），
        // info 与面板「粘贴包名或地址」共用 installPluginFromSourceInput 的完整安装管线
        const direct = await PluginManagerService.installPluginFromSourceInput({
          sourceInput: target,
          scope: 'user',
        });
        if (direct.ok) {
          return JSON.stringify(
            withNextStep(
              { application: 'applied', plugin: pluginName, source: 'direct' },
              'not in known marketplaces; installed directly from the package source; use list_plugins / list_bundles to inspect.',
            ),
          );
        }
        return JSON.stringify(
          failed(
            `plugin "${pluginName}" not found in known marketplaces; direct install failed: ${direct.error ?? 'unknown error'}`,
            'check the package name / GitHub URL / version, or add a marketplace index first and retry install_bundle.',
          ),
        );
      }
      const installed = await PluginManagerService.installFromMarketplace({
        marketplaceName,
        pluginName,
        scope: 'user',
        workspaceRoot: null,
      });
      if (!installed.ok) {
        // info 安装闸门拒绝（engines.dsh/peerDependencies）时给出豁免下一步
        const gateHint = /requires dsh /.test(installed.error ?? '')
          ? ' the host rejects this dsh version; set_version_exemption with acceptRisk=true only after the user explicitly accepts the risk.'
          : '';
        return JSON.stringify(failed(installed.error ?? 'install-failed', gateHint || 'check the marketplace and target name.'));
      }
      return JSON.stringify(
        withNextStep({ application: 'applied', plugin: pluginName, marketplace: marketplaceName, installDir: installed.installDir }, 'installed and enabled; use list_plugins / list_bundles to inspect.'),
      );
    }

    case 'remove_bundle': {
      const hit = await resolveTarget(input.target ?? '');
      if (!hit) {
        return JSON.stringify(failed(`plugin not found: ${input.target ?? ''}`, 'run list_plugins to see installed plugins.'));
      }
      const removed = await PluginManagerService.uninstallPlugin(hit.installDir);
      if (!removed.ok) {
        return JSON.stringify(failed(removed.error ?? 'uninstall-failed'));
      }
      return JSON.stringify(
        withNextStep(
          { application: 'applied', plugin: hit.pluginName, kept: removed.kept === true },
          removed.kept === true ? 'kept on disk (referenced by other registry); records cleared.' : 'uninstalled; version exemptions for this package were revoked.',
        ),
      );
    }

    case 'refresh': {
      // info 强制重扫磁盘清单（官方 discovery rescan 语义）：仅刷新列表，不触发热重载
      const result = await PluginManagerService.refreshPluginDiscovery();
      return JSON.stringify(
        withNextStep(
          { application: 'applied', installed: result.installed },
          'manifest rescan complete; run list_plugins to see the refreshed entries.',
        ),
      );
    }

    case 'list_version_exemptions': {
      const records = exemptions.listDshVersionExemptions();
      return JSON.stringify({ entries: Object.values(records), total: Object.keys(records).length });
    }

    case 'set_version_exemption': {
      // info 官方语义：target 必须是 `package-name@version`，且 acceptRisk 必须显式 true
      const target = input.target ?? '';
      const at = target.lastIndexOf('@');
      if (at <= 0) {
        return JSON.stringify(failed('target must be `package-name@version`', 'e.g. @deepseek-ai/dsh-pet@0.2.3-alpha.3.'));
      }
      const pkg = target.slice(0, at).trim();
      const version = target.slice(at + 1).trim();
      if (!pkg || !version) {
        return JSON.stringify(failed('target must be `package-name@version`'));
      }
      if (input.acceptRisk !== true) {
        return JSON.stringify(
          failed('acceptRisk must be explicitly true', 'only set after the user explicitly accepts crash/data-loss risk.'),
        );
      }
      const { readHostDshVersionLine } = await import('../plugins/pluginDshGate');
      const hostLine = input.runtimeVersion?.trim() || readHostDshVersionLine() || '';
      if (!hostLine) {
        return JSON.stringify(failed('host dsh version line unreadable'));
      }
      exemptions.setDshVersionExemption(pkg, version, hostLine);
      return JSON.stringify(
        withNextStep({ application: 'applied', pkg, version, hostLine }, 'exemption recorded; retry install_bundle, and it is revoked on uninstall.'),
      );
    }

    default: {
      return JSON.stringify(failed(`unsupported action: ${String((input as { action?: unknown }).action)}`));
    }
  }
}
