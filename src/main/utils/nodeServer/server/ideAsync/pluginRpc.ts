/**
 * pluginRpc — /ide/plugin/rpc 入口：IDE 插件容器管理
 *
 * 通道与渲染层 SettingsPluginsPanel 消费契约一致：
 * getState/getRuntimeState/addMarketplace/refreshMarketplace/removeMarketplace/
 * install/previewUpgrade/upgrade/setEnabled/uninstall/pickUserDirectory/setUserDirectory/
 * listBundleRows/setBundleRowDisabled/setDshVersionExemption
 * 扩展通道：getLspServers（插件 LSP 汇总）/ setMcpOverride（插件 MCP 启停门控）
 */
import { dialog } from 'electron';
import path from 'node:path';
import fs from 'node:fs/promises';
import type { LogicFuncProps } from '../../router';
import { broadcastToYunaWindows, getYunaWindowById } from '../../../routerWin/ide/yunaAppWindow';
import {
  addLocalMarketplace,
  buildPluginRuntimeState,
  getMarketplaceAutoUpdateMode,
  getMarketplaceAutoUpdateStatus,
  getPluginPanelState,
  getProjectPluginsRoot,
  getUserPluginsRoot,
  installFromMarketplace,
  installPluginFromSourceInput,
  listMarketplaceUpdates,
  previewPluginUpgrade,
  readIndexedProjectPluginRoots,
  readPluginMcpOverrides,
  refreshMarketplaces,
  refreshPluginDiscovery,
  removeMarketplace,
  reloadPluginRuntime,
  runMarketplaceUpdates,
  scanInstalledPlugins,
  setMarketplaceAutoUpdateMode,
  setPluginEnabled,
  setPluginMcpOverride,
  setUserPluginsRoot,
  uninstallPlugin,
  upgradeMarketplacePlugin,
} from '../../../aiRuntime/ide/plugins/PluginManagerService';
import {
  answerPluginBuildApproval,
  cancelPluginInstallJob,
  getPluginInstallJob,
  listPluginInstallJobs,
  startPluginInstallJob,
} from '../../../aiRuntime/ide/plugins/pluginInstallJobs';
import { addMarketplaceFromInput } from '../../../aiRuntime/ide/plugins/marketplaceStore';
import { importCliMarketplaces } from '../../../aiRuntime/ide/plugins/importCliMarketplaces';
import { listPluginBundleRowViews, setPluginBundleRowConfig, setPluginBundleRowDisabled } from '../../../aiRuntime/ide/plugins/pluginBundleRowToggle';
import { getEffectiveLspServers } from '../../../aiRuntime/ide/plugins/getAllLspServers';
import { getPluginConfigPanel, savePluginConfig } from '../../../aiRuntime/ide/plugins/cordis/pluginConfigStore';
import { getHostRowConfigPanel, saveHostRowConfig } from '../../../aiRuntime/ide/plugins/cordis/hostRowConfigStore';
import {
  listExplicitlyMissingServices,
  listServiceCatalog,
  summarizeApiCoverage,
} from '../../../aiRuntime/ide/plugins/cordis/cordisServiceCatalog';
import {
  DSH_EVENTS,
  DSH_SERVICE_KEYS,
} from '../../../aiRuntime/ide/plugins/cordis/cordisApiCatalog';
import { runPluginPreflightForManifest } from '../../../aiRuntime/ide/plugins/pluginPreflightRuntime';
import { diagnosePluginDirectory } from '../../../aiRuntime/ide/plugins/pluginDoctorRuntime';
import {
  buildBundleRowClientEntries,
  buildClientEntriesResponseSignature,
  buildPluginClientEntryViewCached,
  mergePluginClientEntries,
} from '../../../aiRuntime/ide/plugins/pluginClientRuntime';
import { getPluginDiscoveryVersion } from '../../../aiRuntime/ide/plugins/pluginDiscoveryVersion';
import { getPluginClientModuleRegistry } from '../../../aiRuntime/ide/plugins/cordis/pluginClientModuleRegistry';
import { getPluginLoaderInventoryVersion } from '../../../aiRuntime/ide/plugins/cordis/pluginInventory';
import {
  getClientEntriesResponseCacheMap,
  invalidateClientEntriesResponseCache,
} from '../../../aiRuntime/ide/plugins/pluginClientRuntimeCache';
import { isPluginHostActivationPending, syncPluginActivations } from '../../../aiRuntime/ide/plugins/pluginRuntimeController';
import { listInitializedWorkflowViews, listWorkflowViews, markWorkflowInitialized, readActivatedWorkflowContribution } from '../../../aiRuntime/ide/plugins/workflow/workflowRuntimeList';
import { executeWorkflowSetup } from '../../../aiRuntime/ide/plugins/workflow/workflowSetupRuntime';
import { applyWorkflowGitToggle } from '../../../aiRuntime/ide/plugins/workflow/workflowGitToggle';
import {
  activateWorkflow,
  deactivateWorkflow,
  updateWorkflowState,
} from '../../../aiRuntime/ide/plugins/workflow/workflowActivationRegistry';
import { resolvePluginManifestPathSync, readJsonFile } from '../../../aiRuntime/ide/plugins/pluginFs';
import { setDshVersionExemption, removeDshVersionExemption } from '../../../aiRuntime/ide/plugins/pluginDshExemptionStore';
import { readHostDshVersionLine } from '../../../aiRuntime/ide/plugins/pluginDshGate';
import { isPathInsidePluginRoot } from '../../../aiRuntime/ide/plugins/pluginProjectScopeCore';
import { getGenericLspService } from './lspRpcCore';
import { isLoopbackHost } from './loopbackHost';

export type IdePluginRpcReq = {
  action?: string;
  yunaWinId?: string;
  payload?: Record<string, unknown>;
};

export type IdePluginRpcResp = {
  ok: boolean;
  // info remote 桥应答的 error 为官方 RemoteError 形态（{code,message} 对象）；其余通道为字符串
  error?: string | { code: string; message: string };
  [key: string]: unknown;
};

type Props = LogicFuncProps<IdePluginRpcReq, IdePluginRpcResp>;

/** 读取 payload 字段（宽松对象访问） */
function payloadField(payload: Record<string, unknown>, key: string): unknown {
  return payload ? payload[key] : undefined;
}

/**
 * 按调用窗口解析工作区根（项目插件/运行态的窗口级数据源）：
 * 无窗口身份时回落全局「上次工作区」，与插件扫描使用同一数据源。
 */
async function resolveWindowWorkspaceRoot(yunaWinId: string): Promise<string | null> {
  const { readIdeRootForWindow } = await import('./workspaceWindowRoots');
  return readIdeRootForWindow(yunaWinId || undefined);
}

/** 广播插件变更到全部存活 IDE 窗口（渲染层 subscribePluginsChanged 刷新） */
const PLUGINS_CHANGED_CHANNEL = 'yuna-shell:pluginsChanged';

function broadcastPluginsChanged(): void {
  invalidateClientEntriesResponseCache();
  broadcastToYunaWindows(PLUGINS_CHANGED_CHANNEL);
  // info 插件/设置变更可能改变 LSP 配置：后台热重载，失败回退旧配置且不阻塞 RPC
  void getGenericLspService().reload().catch(() => undefined);
}

/** 添加市场（五种源统一入口：directory/file/url/github/git；直链与 git+ 地址兼容官方 dsh format:1 市场 index） */
async function addMarketplaceByInput(input: string): Promise<{ ok: boolean; error?: string; name?: string; replaced?: boolean }> {
  // info 本地目录沿用旧错误码语义（面板兼容）；其余源走 addMarketplaceFromInput
  const isLocalPath = !/^https?:\/\//i.test(input) && !input.includes('@') && (path.isAbsolute(input) || input.startsWith('./') || input.startsWith('../') || input.startsWith('~'));
  if (isLocalPath) {
    try {
      const abs = path.resolve(input.replace(/^~(?=\/|\\|$)/, ''));
      const stat = await fs.stat(abs);
      if (stat.isDirectory()) {
        const r = await addLocalMarketplace(abs);
        return r.ok ? { ok: true, name: r.name, replaced: true } : { ok: false, error: r.error };
      }
    } catch {
      // info 本地路径不存在则继续走统一入口（给出解析器错误）
    }
  }
  try {
    const r = await addMarketplaceFromInput(input);
    return { ok: true, name: r.name, replaced: r.replaced };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

/** 校验待卸载目录位于用户/项目插件根内 */
async function resolveUninstallDir(
  installDir: string,
  yunaWinId: string,
): Promise<{ ok: true; dir: string } | { ok: false; error: string }> {
  const userRoot = path.resolve(getUserPluginsRoot());
  const projectRoot = await getProjectPluginsRoot(yunaWinId);
  const resolved = path.resolve(installDir);
  const insideUserRoot = isPathInsidePluginRoot(resolved, userRoot);
  const insideProjectRoot = projectRoot ? isPathInsidePluginRoot(resolved, projectRoot) : false;
  // info 已卸载索引的登记项目根同样合法：项目关闭/切换后，当前窗口项目根不再命中，
  //      但 uninstallPlugin 本身按登记索引汇总各项目 registry——校验域与操作域保持一致，
  //      否则项目级插件在项目关闭后永远卸载不掉（install-dir-outside-plugins-root）
  const insideIndexedRoot = readIndexedProjectPluginRoots().some((root) =>
    isPathInsidePluginRoot(resolved, root),
  );
  if (!insideUserRoot && !insideProjectRoot && !insideIndexedRoot) {
    return { ok: false, error: 'install-dir-outside-plugins-root' };
  }
  return { ok: true, dir: resolved };
}

/**
 * 确保宿主 cordis 运行时已启动（内置组合行依赖运行时挂载，无已安装插件时也需启动）
 *
 * @returns 启动失败时为错误文本；成功或已启动返回 null
 */
async function ensureHostRuntimeForBuiltinRows(): Promise<string | null> {
  try {
    const { ensureCordisHostRuntimeStarted } = await import(
      '../../../aiRuntime/ide/plugins/cordis/cordisRuntime'
    );
    await ensureCordisHostRuntimeStarted();
    return null;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.warn(`[ide-plugin] 宿主 cordis 运行时启动失败: ${message}`);
    return message;
  }
}

/** /ide/plugin/rpc 入口 */
export default async function (props: Props): Promise<IdePluginRpcResp> {
  // info 加固：仅接受本机回环 Host——全局 CORS 为 *，恶意网页可经 DNS rebinding 同域
  // info 直达管理端点（安装/构建审批链可达宿主权限执行）
  if (!isLoopbackHost(props.requestBody.headers?.host)) {
    return { ok: false, error: 'forbidden-host' };
  }
  const body = (props?.requestBody?.body ?? {}) as Record<string, unknown>;
  const action = typeof body.action === 'string' ? body.action : '';
  const payload = (body.payload ?? {}) as Record<string, unknown>;
  // info 窗口身份：项目插件根/运行态按调用窗口解析（多窗口各自工作区的项目插件互不串）
  const yunaWinId = typeof body.yunaWinId === 'string' ? body.yunaWinId : '';

  switch (action) {
    // info 面板状态（installed + marketplaces + 目录配置）
    case 'plugins:getState': {
      const state = await getPluginPanelState(yunaWinId);
      return { ok: true, ...state };
    }

    // info 强制重扫插件清单（面板头部「刷新」；仅列表刷新，不触发热重载）
    case 'plugins:refresh': {
      const result = await refreshPluginDiscovery(yunaWinId);
      return { ok: true, ...result };
    }

    // info 运行态（启用插件的技能/命令/MCP 贡献聚合）
    case 'plugins:getRuntimeState': {
      // info 内置宿主组合行由运行时挂载：无已安装插件时打开面板也需确保运行时已启动
      await ensureHostRuntimeForBuiltinRows();
      const runtime = await buildPluginRuntimeState(await resolveWindowWorkspaceRoot(yunaWinId));
      return { ok: true, ...runtime };
    }

    // info 已启用插件的客户端入口清单（渲染层据此加载 UI 并挂槽位）
    case 'plugins:getClientEntries': {
      const baseUrl = String(payloadField(payload, 'baseUrl') ?? '').trim();
      if (!baseUrl) {
        return { ok: false, error: 'invalid-base-url' };
      }
      const workspaceRoot = await resolveWindowWorkspaceRoot(yunaWinId);
      // info 按调用窗口扫描当前工作区已安装插件（一次扫描）：同步宿主侧激活集合，
      //      避免入口被完整运行态聚合（LSP/cordis/模型目录）阻塞；未完成宿主接入的插件
      //      不提前下发客户端入口，收敛后广播刷新清单
      const installed = await scanInstalledPlugins(yunaWinId || undefined);
      syncPluginActivations(
        installed
          .filter((record) => record.enabled)
          .map((record) => ({ installDir: record.installDir, scope: record.scope })),
        // info 客户端清单轮询是只读查询：安装中目录扫描瞬态波动不得触发停用，
        //      否则并发安装会把刚激活的插件反复卸载，并可能冲掉已注册工具/路由。
        { workspaceRoot: workspaceRoot ?? null, deactivateMissing: false },
      );
      const cacheKey = [yunaWinId, workspaceRoot ?? '', baseUrl.trim()].join('\u0001');
      const records = installed.map((record) => ({
        installDir: record.installDir,
        pluginName: record.pluginName,
        displayName: record.displayName,
        scope: record.scope,
        enabled: record.enabled,
        pending: isPluginHostActivationPending(record.installDir),
      }));
      const signature = buildClientEntriesResponseSignature({
        baseUrl,
        ...(yunaWinId ? { yunaWinId } : {}),
        workspaceRoot: workspaceRoot ?? null,
        discoveryVersion: getPluginDiscoveryVersion(),
        loaderInventoryVersion: getPluginLoaderInventoryVersion(),
        records,
      });
      const cachedResponse = getClientEntriesResponseCacheMap().get(cacheKey);
      if (cachedResponse && cachedResponse.signature === signature) {
        return {
          ok: true,
          entries: cachedResponse.response.entries,
          workspaceRoot: cachedResponse.response.workspaceRoot,
        };
      }
      const entries = records
        .filter((record) => record.enabled && !record.pending)
        .map((record) =>
          buildPluginClientEntryViewCached({
            installDir: record.installDir,
            pluginName: record.displayName || record.pluginName,
            scope: record.scope,
            baseUrl,
            ...(yunaWinId ? { yunaWinId } : {}),
          }),
        )
        .filter((entry): entry is NonNullable<typeof entry> => entry !== null);
      // info 宿主内置组合行（含 CUA 客户端面）由 cordis 运行时挂载：无已安装插件时
      //      也必须先启动运行时，否则内置行不挂载、渲染层取不到内置插件条目
      await ensureHostRuntimeForBuiltinRows();
      // info bundle 组合行的 client 包（如官方 plugin-market bundle 的 ui-plugin-market 行）
      //      按官方 client-modules「扫描 Loader 条目」语义并入激活清单：行包是 cordis
      //      loader 条目而非独立安装目录，不并入则发现页等组合行 UI 永远不会激活
      const bundleEntries = buildBundleRowClientEntries({ baseUrl, ...(yunaWinId ? { yunaWinId } : {}) });
      // info workspaceRoot 作为渲染层客户端清单的作用域标识：切换工作区时据此 teardown 旧贡献
      const registry = getPluginClientModuleRegistry();
      const withSyncedConfig = (entry: (typeof entries)[number]): (typeof entries)[number] => {
        if (!entry.packageName || !registry) {
          return entry;
        }
        const config = registry.getSyncedConfig(entry.packageName);
        return config === undefined ? entry : { ...entry, config };
      };
      const response = {
        entries: mergePluginClientEntries(entries, bundleEntries).map(withSyncedConfig),
        workspaceRoot: workspaceRoot ?? null,
      };
      getClientEntriesResponseCacheMap().set(cacheKey, { signature, response });
      return { ok: true, entries: response.entries, workspaceRoot: response.workspaceRoot };
    }

    // info 添加市场（github/git/url/file/directory 五种源）
    case 'plugins:addMarketplace': {
      const input = String(payloadField(payload, 'input') ?? '').trim();
      if (!input) {
        return { ok: false, error: 'invalid-input' };
      }
      const r = await addMarketplaceByInput(input);
      if (!r.ok) {
        return { ok: false, error: r.error };
      }
      broadcastPluginsChanged();
      return { ok: true, name: r.name, replaced: r.replaced === true };
    }

    // info 导入编码 CLI（Claude Code）已知市场源：本地物化优先 directory 原位接入，幂等软导入
    case 'plugins:importCliMarketplaces': {
      const result = await importCliMarketplaces();
      if (result.imported.length > 0) {
        broadcastPluginsChanged();
      }
      return { ok: true, imported: result.imported, failed: result.failed };
    }

    // info 市场自动更新配置与最近一次执行状态
    case 'plugins:getAutoUpdate': {
      return { ok: true, mode: getMarketplaceAutoUpdateMode(), status: getMarketplaceAutoUpdateStatus() };
    }

    // info 设置市场自动更新模式（off/notify/auto）
    case 'plugins:setAutoUpdate': {
      const mode = String(payloadField(payload, 'mode') ?? '');
      if (mode !== 'off' && mode !== 'notify' && mode !== 'auto') {
        return { ok: false, error: 'invalid-auto-update-mode' };
      }
      setMarketplaceAutoUpdateMode(mode);
      broadcastPluginsChanged();
      return { ok: true, mode };
    }

    // info 检查市场插件更新（只读；不落盘）
    case 'plugins:checkUpdates': {
      const rows = await listMarketplaceUpdates(yunaWinId);
      return { ok: true, rows };
    }

    // info 立即执行自动更新（按当前配置模式；auto 时会真实升级）
    case 'plugins:upgradeAll': {
      const result = await runMarketplaceUpdates({
        yunaWinId,
        workspaceRoot: (await resolveWindowWorkspaceRoot(yunaWinId)) ?? null,
      });
      if (result.upgraded.length > 0) {
        broadcastPluginsChanged();
      }
      return { ok: true, ...result };
    }

    // info 刷新市场（按名刷新：本地重定位清单；远程重新物化；名称变更自动迁移记录）
    case 'plugins:refreshMarketplace': {
      const name = String(payloadField(payload, 'name') ?? '');
      if (!name) {
        return { ok: false, error: 'invalid-name' };
      }
      const count = await refreshMarketplaces();
      broadcastPluginsChanged();
      // info 刷新后重取面板态，error 视图反映最新清单读取结果（成功读取为 null）
      const state = await getPluginPanelState(yunaWinId);
      const target = state.marketplaces.find((m) => m.name === name);
      if (!target) {
        return { ok: false, error: 'marketplace-not-found' };
      }
      const viewError = typeof target.error === 'string' ? target.error : undefined;
      return { ok: true, pluginCount: count, error: viewError };
    }

    // info 移除市场（远程源同步清理托管缓存路径）
    case 'plugins:removeMarketplace': {
      const name = String(payloadField(payload, 'name') ?? '');
      const removed = await removeMarketplace(name);
      if (!removed) {
        return { ok: false, error: 'marketplace-not-found' };
      }
      broadcastPluginsChanged();
      return { ok: true };
    }

    // info 安装插件（市场清单 source 驱动：relative/github/git/git-subdir；或本地目录直装）
    case 'plugins:install': {
      const marketplaceName = String(payloadField(payload, 'marketplaceName') ?? '');
      const pluginName = String(payloadField(payload, 'pluginName') ?? '');
      const scope = String(payloadField(payload, 'scope') ?? 'user') === 'project' ? 'project' : 'user';
      // info 未信任签名来源需用户显式确认（trust=true 后放行）
      const allowUntrusted = payloadField(payload, 'trust') === true;
      if (!pluginName) {
        return { ok: false, error: 'invalid-install-payload' };
      }
      // info project 域需要工作区（服务层无工作区时报 project-scope-requires-workspace）
      if (scope === 'project') {
        const projectRoot = await getProjectPluginsRoot(yunaWinId);
        if (!projectRoot) {
          return { ok: false, error: 'project-scope-requires-workspace' };
        }
      }
      // info 市场安装：清单条目 source 决定物化方式（相对目录/克隆仓库/元数据合成）
      if (marketplaceName) {
        const r = await installFromMarketplace({
          marketplaceName,
          pluginName,
          scope,
          workspaceRoot: (await resolveWindowWorkspaceRoot(yunaWinId)) ?? null,
          ...(allowUntrusted ? { allowUntrusted: true } : {}),
        });
        if (!r.ok) {
          return { ok: false, error: r.error };
        }
        broadcastPluginsChanged();
        return { ok: true };
      }
      // info 直装：pluginName 为 npm 包名 / GitHub 地址 / git 地址 / 本地目录（dsh 原生粘贴安装语义）
      const r = await installPluginFromSourceInput({
        sourceInput: pluginName,
        scope,
        ...(yunaWinId ? { yunaWinId } : {}),
        ...(allowUntrusted ? { allowUntrusted: true } : {}),
      });
      if (!r.ok) {
        return { ok: false, error: r.error };
      }
      broadcastPluginsChanged();
      return { ok: true };
    }

    // info 启动安装任务（市场安装或本地目录直装；返回可轮询/可取消的 jobId）
    case 'plugins:startInstall': {
      const marketplaceName = String(payloadField(payload, 'marketplaceName') ?? '').trim();
      const pluginName = String(payloadField(payload, 'pluginName') ?? '').trim();
      const scope = String(payloadField(payload, 'scope') ?? 'user') === 'project' ? 'project' : 'user';
      if (!pluginName) {
        return { ok: false, error: 'invalid-install-payload' };
      }
      if (scope === 'project' && !(await getProjectPluginsRoot(yunaWinId))) {
        return { ok: false, error: 'project-scope-requires-workspace' };
      }
      try {
        const job = startPluginInstallJob({
          ...(marketplaceName ? { marketplaceName } : {}),
          pluginName,
          scope,
          workspaceRoot: (await resolveWindowWorkspaceRoot(yunaWinId)) ?? null,
          ...(yunaWinId ? { yunaWinId } : {}),
          ...(payloadField(payload, 'trust') === true ? { allowUntrusted: true } : {}),
        });
        return { ok: true, job };
      } catch (error) {
        return { ok: false, error: error instanceof Error ? error.message : String(error) };
      }
    }

    // info 查询单个安装任务状态（轮询进度/终态）
    case 'plugins:installJob': {
      const jobId = String(payloadField(payload, 'jobId') ?? '');
      if (!jobId) {
        return { ok: false, error: 'invalid-job-id' };
      }
      const job = getPluginInstallJob(jobId);
      if (!job) {
        return { ok: false, error: 'install-job-not-found' };
      }
      return { ok: true, job };
    }

    // info 列出安装任务（新任务在前）
    case 'plugins:listInstallJobs': {
      return { ok: true, jobs: listPluginInstallJobs() };
    }

    // info 取消运行中的安装任务（阶段边界生效，提交前取消不覆盖旧版本）
    case 'plugins:cancelInstall': {
      const jobId = String(payloadField(payload, 'jobId') ?? '');
      if (!jobId) {
        return { ok: false, error: 'invalid-job-id' };
      }
      const accepted = cancelPluginInstallJob(jobId);
      return accepted ? { ok: true } : { ok: false, error: 'install-job-not-running' };
    }

    // info 回应构建放行确认（allow/deny + 是否记住），唤醒挂起的安装任务
    case 'plugins:answerBuildApproval': {
      const jobId = String(payloadField(payload, 'jobId') ?? '');
      if (!jobId) {
        return { ok: false, error: 'invalid-job-id' };
      }
      const decision = payloadField(payload, 'decision') === 'allow' ? 'allow' : 'deny';
      const remember = payloadField(payload, 'remember') === true;
      const accepted = answerPluginBuildApproval(jobId, decision, remember);
      return accepted ? { ok: true } : { ok: false, error: 'build-approval-not-pending' };
    }

    // info 升级预览（dry-run：作用域解析 + 版本变更分类，不落盘）
    case 'plugins:previewUpgrade': {
      const marketplaceName = String(payloadField(payload, 'marketplaceName') ?? '');
      const pluginName = String(payloadField(payload, 'pluginName') ?? '');
      const scope = payloadField(payload, 'scope') === 'project' ? 'project' : payloadField(payload, 'scope') === 'user' ? 'user' : undefined;
      if (!marketplaceName || !pluginName) {
        return { ok: false, error: 'invalid-upgrade-payload' };
      }
      const preview = await previewPluginUpgrade({
        marketplaceName,
        pluginName,
        ...(scope ? { scope } : {}),
        across: payloadField(payload, 'across') === true,
        workspaceRoot: (await resolveWindowWorkspaceRoot(yunaWinId)) ?? null,
        yunaWinId,
      });
      if (!preview.ok) {
        return { ok: false, error: preview.error };
      }
      return { ok: true, rows: preview.rows };
    }

    // info 真实升级（按市场目录最新版本重装覆盖，跨域时逐域升级）
    case 'plugins:upgrade': {
      const marketplaceName = String(payloadField(payload, 'marketplaceName') ?? '');
      const pluginName = String(payloadField(payload, 'pluginName') ?? '');
      const scope = payloadField(payload, 'scope') === 'project' ? 'project' : payloadField(payload, 'scope') === 'user' ? 'user' : undefined;
      if (!marketplaceName || !pluginName) {
        return { ok: false, error: 'invalid-upgrade-payload' };
      }
      // info project 域需要工作区
      if (scope === 'project' && !(await getProjectPluginsRoot(yunaWinId))) {
        return { ok: false, error: 'project-scope-requires-workspace' };
      }
      const result = await upgradeMarketplacePlugin({
        marketplaceName,
        pluginName,
        ...(scope ? { scope } : {}),
        across: payloadField(payload, 'across') === true,
        workspaceRoot: (await resolveWindowWorkspaceRoot(yunaWinId)) ?? null,
        yunaWinId,
        ...(payloadField(payload, 'trust') === true ? { allowUntrusted: true } : {}),
      });
      if (!result.ok) {
        return { ok: false, error: result.error };
      }
      broadcastPluginsChanged();
      return { ok: true, installDir: result.installDir };
    }

    // info 启停插件（存储偏好 + 安装元数据双写 + 运行时激活/注销；失败回滚）
    case 'plugins:setEnabled': {
      const installDir = String(payloadField(payload, 'installDir') ?? '');
      const enabled = payloadField(payload, 'enabled') === true;
      if (!installDir) {
        return { ok: false, error: 'invalid-install-dir' };
      }
      const result = await setPluginEnabled(installDir, enabled, yunaWinId);
      if (!result.ok) {
        return { ok: false, error: result.error };
      }
      broadcastPluginsChanged();
      return { ok: true };
    }

    // info 热重载插件运行时（配置变更后无需重启进程）
    case 'plugins:reload': {
      const installDir = String(payloadField(payload, 'installDir') ?? '');
      if (!installDir) {
        return { ok: false, error: 'invalid-install-dir' };
      }
      const result = await reloadPluginRuntime(installDir, yunaWinId);
      if (!result.ok) {
        return { ok: false, error: result.error };
      }
      broadcastPluginsChanged();
      return { ok: true };
    }

    // info 读取插件 bundle patch 行视图（含禁用/不可解析行，面板行级开关列表用）
    case 'plugins:listBundleRows': {
      const installDir = String(payloadField(payload, 'installDir') ?? '');
      if (!installDir) {
        return { ok: false, error: 'invalid-install-dir' };
      }
      const resolved = await resolveUninstallDir(installDir, yunaWinId);
      if (!resolved.ok) {
        return { ok: false, error: resolved.error };
      }
      return { ok: true, rows: listPluginBundleRowViews(resolved.dir) };
    }

    // info 改写 bundle patch 行级开关（官方 override 行语义：最后匹配行写 disabled，热重载生效）
    case 'plugins:setBundleRowDisabled': {
      const installDir = String(payloadField(payload, 'installDir') ?? '');
      const rowId = String(payloadField(payload, 'rowId') ?? '');
      const disabled = payloadField(payload, 'disabled') === true;
      if (!installDir || !rowId) {
        return { ok: false, error: 'invalid-input' };
      }
      const resolved = await resolveUninstallDir(installDir, yunaWinId);
      if (!resolved.ok) {
        return { ok: false, error: resolved.error };
      }
      const toggled = setPluginBundleRowDisabled(resolved.dir, rowId, disabled);
      if (!toggled.ok) {
        return { ok: false, error: toggled.error };
      }
      // info 官方语义：改写后热重载生效（收集期剔除禁用行 + 停用链卸载旧行）；失败透出错误码
      const reloaded = await reloadPluginRuntime(installDir, yunaWinId);
      if (!reloaded.ok) {
        return { ok: false, error: reloaded.error };
      }
      broadcastPluginsChanged();
      return { ok: true, rows: listPluginBundleRowViews(resolved.dir) };
    }

    // info 热更 bundle patch 子行配置（官方 override config 整段替换语义：写盘 + loader.update 热更）
    case 'plugins:setBundleRowConfig': {
      const installDir = String(payloadField(payload, 'installDir') ?? '');
      const rowId = String(payloadField(payload, 'rowId') ?? '');
      const config = payloadField(payload, 'config');
      if (!installDir || !rowId || !config || typeof config !== 'object' || Array.isArray(config)) {
        return { ok: false, error: 'invalid-input' };
      }
      const resolved = await resolveUninstallDir(installDir, yunaWinId);
      if (!resolved.ok) {
        return { ok: false, error: resolved.error };
      }
      const result = await setPluginBundleRowConfig(
        resolved.dir,
        rowId,
        config as Record<string, unknown>,
      );
      if (!result.ok) {
        return { ok: false, error: result.error };
      }
      broadcastPluginsChanged();
      return { ok: true, hotUpdated: result.hotUpdated, rows: listPluginBundleRowViews(resolved.dir) };
    }

    // info dsh 版本豁免（官方 set_version_exemption 语义）：acceptRisk 登记/撤销 pkg@version
    // info 身份两种入参：marketplace 场景直接传 pkg/version（插件未安装也可登记）；已安装场景传 installDir
    case 'plugins:setDshVersionExemption': {
      let pkg = String(payloadField(payload, 'pkg') ?? '').trim();
      let version = String(payloadField(payload, 'version') ?? '').trim();
      const installDir = String(payloadField(payload, 'installDir') ?? '');
      if ((!pkg || !version) && installDir) {
        const resolved = await resolveUninstallDir(installDir, yunaWinId);
        if (!resolved.ok) {
          return { ok: false, error: resolved.error };
        }
        const manifest = readJsonFile<{ name?: unknown; version?: unknown }>(path.join(resolved.dir, 'package.json'));
        pkg = typeof manifest?.name === 'string' ? manifest.name.trim() : '';
        version = typeof manifest?.version === 'string' ? manifest.version.trim() : '';
      }
      if (!pkg || !version) {
        return { ok: false, error: 'dsh-package-identity-unreadable' };
      }
      const accepted = payloadField(payload, 'accepted') === true;
      if (accepted) {
        const hostLine = readHostDshVersionLine();
        if (!hostLine) {
          return { ok: false, error: 'dsh-host-line-unreadable' };
        }
        setDshVersionExemption(pkg, version, hostLine);
      } else {
        removeDshVersionExemption(pkg, version);
      }
      broadcastPluginsChanged();
      return { ok: true, pkg, version, accepted };
    }

    // info 读取插件配置面板数据（字段元数据 + 已保存值 + 默认值合并结果）
    case 'plugins:getConfig': {
      const installDir = String(payloadField(payload, 'installDir') ?? '');
      if (!installDir) {
        return { ok: false, error: 'invalid-install-dir' };
      }
      const resolved = await resolveUninstallDir(installDir, yunaWinId);
      if (!resolved.ok) {
        return { ok: false, error: resolved.error };
      }
      return { ok: true, ...(await getPluginConfigPanel(resolved.dir)) };
    }

    // info 宿主 Host 服务 remote 桥（官方 gateway remote.<namespace> 语义的宿主等价）：
    //      渲染层 client 插件对 Host 服务的 remote 端点调用（如 pluginMarket.search）
    //      转发到 cordis root ctx 上已挂载的服务实例；应答 {ok,value}/{ok:false,error}
    case 'cordis:remoteCall': {
      const namespace = String(payloadField(payload, 'namespace') ?? '').trim();
      const method = String(payloadField(payload, 'method') ?? '').trim();
      const hydrateRemoteArg = (value: unknown): unknown => {
        if (Array.isArray(value)) return value.map(hydrateRemoteArg);
        if (!value || typeof value !== 'object') return value;
        const record = value as Record<string, unknown>;
        if (record.__dshRemoteAbortSignal === true) return new AbortController().signal;
        if (typeof record.__dshRemoteBytesBase64 === 'string') {
          return Buffer.from(record.__dshRemoteBytesBase64, 'base64');
        }
        return Object.fromEntries(Object.entries(record).map(([key, item]) => [key, hydrateRemoteArg(item)]));
      };
      const rawArgs = Array.isArray(payloadField(payload, 'args'))
        ? hydrateRemoteArg(payloadField(payload, 'args')) as unknown[]
        : [];
      if (!namespace || !method || !/^[A-Za-z][\w-]*$/.test(namespace)) {
        return { ok: false, error: { code: 'gateway/invalid-call', message: 'invalid remote namespace or method' } };
      }
      const { ensureCordisHostRuntimeStarted, getRootCtx } = await import(
        '../../../aiRuntime/ide/plugins/cordis/cordisRuntime'
      );
      let ctx = getRootCtx();
      if (!ctx) {
        // info 无已安装插件时首个 remote 调用可能早于插槽清单装配：补一次宿主启动
        await ensureCordisHostRuntimeStarted().catch(() => undefined);
        ctx = getRootCtx();
      }
      if (!ctx) {
        return { ok: false, error: { code: 'gateway/unavailable', message: 'cordis runtime not started' } };
      }
      let service: unknown;
      try {
        service = ctx.get(namespace);
      } catch {
        service = undefined;
      }
      const { resolveDshRemoteMethod } = await import(
        '../../../aiRuntime/ide/plugins/cordis/cordisTypertFastPath'
      );
      const resolvedMethod = resolveDshRemoteMethod(ctx, service, namespace, method);
      if (!resolvedMethod) {
        return {
          ok: false,
          error: { code: 'gateway/not-found', message: `remote endpoint not available: ${namespace}/${method}` },
        };
      }
      const { hydrateDshRemoteCallArgs } = await import(
        '../../../aiRuntime/ide/plugins/cordis/services/dshActionCardBridge'
      );
      try {
        const args = await hydrateDshRemoteCallArgs(
          namespace,
          method,
          rawArgs,
          resolvedMethod.service ?? service,
        );
        // info 官方 Typert 描述符声明了取消信号入参时，Host 实现方法末尾需要 signal；
        //      客户端未显式传入（或经 IPC 水合成新信号）时补一个本次调用期的取消信号
        if (
          resolvedMethod.cancellation === true
          && !(args[args.length - 1] instanceof AbortSignal)
        ) {
          args.push(new AbortController().signal);
        }
        const value = await resolvedMethod.fn(...args);
        return { ok: true, value: value ?? null };
      } catch (error) {
        return {
          ok: false,
          error: {
            code: 'gateway/remote-threw',
            message: error instanceof Error ? error.message : String(error),
          },
        };
      }
    }

    // info Host Connection RPC 桥（官方 connection.rpc 调用经 nodeServer 中转主进程 channel handler）
    case 'cordis:connectionCall': {
      const { dispatchCordisConnectionRpc } = await import(
        '../../../aiRuntime/ide/plugins/cordis/services/cordisConnectionService'
      );
      return await dispatchCordisConnectionRpc(
        String(payloadField(payload, 'channel') ?? ''),
        String(payloadField(payload, 'endpoint') ?? ''),
        payloadField(payload, 'payload'),
      );
    }

    // info 读取宿主组合行配置（如 ui-cua 开关与偏好；配置面板与 configForms 桥数据面）
    case 'plugins:getHostRowConfig': {
      const rowId = String(payloadField(payload, 'rowId') ?? '').trim();
      if (!rowId) {
        return { ok: false, error: 'invalid-row-id' };
      }
      const panel = getHostRowConfigPanel(rowId);
      if (!panel) {
        return { ok: false, error: 'unknown-host-row' };
      }
      return { ok: true, ...panel };
    }

    // info 保存宿主组合行配置（校验通过才落盘；热更已挂载行，volatile 字段走官方 loader.update 直写）
    case 'plugins:saveHostRowConfig': {
      const rowId = String(payloadField(payload, 'rowId') ?? '').trim();
      if (!rowId) {
        return { ok: false, error: 'invalid-row-id' };
      }
      const saved = saveHostRowConfig(rowId, payloadField(payload, 'config'));
      if (!saved.ok) {
        return { ok: false, error: saved.errors.join('；'), errors: saved.errors };
      }
      let hotUpdated = false;
      try {
        const [{ getRootCtx }, { updateBundleRowConfig }] = await Promise.all([
          import('../../../aiRuntime/ide/plugins/cordis/cordisRuntime'),
          import('../../../aiRuntime/ide/plugins/cordis/services/cordisBundleMount'),
        ]);
        const ctx = getRootCtx();
        if (ctx) {
          hotUpdated = await updateBundleRowConfig(ctx, rowId, saved.values);
        }
      } catch (error) {
        // info 热更失败不回收已保存配置：下次启动按新配置加载
        console.warn(
          `[ide-plugin] 宿主行配置热更失败 ${rowId}: ${error instanceof Error ? error.message : String(error)}`,
        );
      }
      // info 宿主行配置只变更行参数（如 ui-cua 偏好），不属于插件安装/启停面；
      //      不广播 plugins:changed，避免触发全量客户端插件重装配导致设置详情被卸载
      return { ok: true, values: saved.values, hotUpdated };
    }

    // info 保存插件配置（校验通过才落盘与热更）
    case 'plugins:saveConfig': {
      const installDir = String(payloadField(payload, 'installDir') ?? '');
      if (!installDir) {
        return { ok: false, error: 'invalid-install-dir' };
      }
      const resolved = await resolveUninstallDir(installDir, yunaWinId);
      if (!resolved.ok) {
        return { ok: false, error: resolved.error };
      }
      const saved = await savePluginConfig(resolved.dir, payloadField(payload, 'config'));
      if (!saved.ok) {
        return { ok: false, error: saved.errors.join('；'), errors: saved.errors };
      }
      broadcastPluginsChanged();
      return { ok: true, values: saved.config };
    }

    // info 卸载插件（删目录 + 清记录）；dryRun 只校验并返回预览结果
    case 'plugins:uninstall': {
      const installDir = String(payloadField(payload, 'installDir') ?? '');
      if (!installDir) {
        return { ok: false, error: 'invalid-install-dir' };
      }
      // info 安全校验：仅允许卸载用户/项目插件根内的目录（project 域安装的插件也要能卸载）
      const resolved = await resolveUninstallDir(installDir, yunaWinId);
      if (!resolved.ok) {
        return { ok: false, error: resolved.error };
      }
      const dryRun = payloadField(payload, 'dryRun') === true;
      const r = await uninstallPlugin(resolved.dir, { dryRun });
      if (!r.ok) {
        return { ok: false, error: r.error };
      }
      if (!dryRun) {
        broadcastPluginsChanged();
      }
      return {
        ok: true,
        ...(dryRun
          ? {
              dryRun: true,
              wouldDelete: r.wouldDelete === true,
              ...(r.kept ? { kept: true } : {}),
              ...(r.reason ? { reason: r.reason } : {}),
            }
          : {}),
      };
    }

    // info 卸载预览（dry-run：引用保护/路径校验与真实卸载一致，不落盘）
    case 'plugins:previewUninstall': {
      const installDir = String(payloadField(payload, 'installDir') ?? '');
      if (!installDir) {
        return { ok: false, error: 'invalid-install-dir' };
      }
      const resolved = await resolveUninstallDir(installDir, yunaWinId);
      if (!resolved.ok) {
        return { ok: false, error: resolved.error };
      }
      const r = await uninstallPlugin(resolved.dir, { dryRun: true });
      if (!r.ok) {
        return { ok: false, error: r.error };
      }
      return {
        ok: true,
        dryRun: true,
        wouldDelete: r.wouldDelete === true,
        ...(r.kept ? { kept: true } : {}),
        ...(r.reason ? { reason: r.reason } : {}),
      };
    }

    // info 原生目录选择（用户插件根 / 安装来源）
    case 'plugins:pickUserDirectory': {
      const yunaWinId = typeof body.yunaWinId === 'string' ? body.yunaWinId : '';
      const win = yunaWinId ? getYunaWindowById(yunaWinId) : null;
      if (!win) {
        return { ok: false, error: 'window-not-found' };
      }
      const result = await dialog.showOpenDialog(win, {
        properties: ['openDirectory', 'createDirectory'],
      });
      if (result.canceled || result.filePaths.length === 0) {
        return { ok: true, canceled: true };
      }
      return { ok: true, path: result.filePaths[0] };
    }

    // info 设置用户插件根（reset=true 回落默认）
    case 'plugins:setUserDirectory': {
      if (payloadField(payload, 'reset') === true) {
        setUserPluginsRoot(null);
        broadcastPluginsChanged();
        return { ok: true };
      }
      const dir = String(payloadField(payload, 'path') ?? '').trim();
      if (!dir) {
        return { ok: false, error: 'invalid-path' };
      }
      try {
        const stat = await fs.stat(dir);
        if (!stat.isDirectory()) {
          return { ok: false, error: 'not-a-directory' };
        }
      } catch {
        return { ok: false, error: 'path-not-found' };
      }
      setUserPluginsRoot(path.resolve(dir));
      broadcastPluginsChanged();
      return { ok: true };
    }

    // info 插件 LSP 汇总（builtin + 用户插件 + 工作区插件四层合并）
    case 'plugins:getLspServers': {
      const workspaceRoot = String(payloadField(payload, 'workspaceRoot') ?? '') || null;
      const servers = await getEffectiveLspServers(workspaceRoot);
      return { ok: true, servers };
    }

    // info 插件 MCP overrides（server 粒度启停/自启门控）
    case 'plugins:setMcpOverride': {
      const serverId = String(payloadField(payload, 'serverId') ?? '');
      if (!serverId) {
        return { ok: false, error: 'invalid-server-id' };
      }
      const rawOverride = payloadField(payload, 'override');
      if (!rawOverride || typeof rawOverride !== 'object') {
        setPluginMcpOverride(serverId, null);
      } else {
        const obj = rawOverride as Record<string, unknown>;
        const enabled = typeof obj.enabled === 'boolean' ? obj.enabled : undefined;
        const autoStart = typeof obj.autoStart === 'boolean' ? obj.autoStart : undefined;
        setPluginMcpOverride(serverId, { ...(enabled !== undefined ? { enabled } : {}), ...(autoStart !== undefined ? { autoStart } : {}) });
      }
      broadcastPluginsChanged();
      return { ok: true, overrides: readPluginMcpOverrides() };
    }

    // info 插件服务面目录与缺口诊断（说明插件为何未激活）
    case 'plugins:getServiceCatalog': {
      return {
        ok: true,
        entries: listServiceCatalog(),
        // info api-catalog 覆盖度（cordis_inspect 等价查询面）：全量口径与显式缺失
        coverage: summarizeApiCoverage(DSH_SERVICE_KEYS, DSH_EVENTS.length),
        events: DSH_EVENTS,
        explicitlyMissing: listExplicitlyMissingServices(DSH_SERVICE_KEYS),
      };
    }

    // info 插件前置检查（命令/可执行/服务三类环境依赖）
    case 'plugins:preflight': {
      const rawDir = String(payloadField(payload, 'installDir') ?? '');
      if (!rawDir) {
        return { ok: false, error: 'invalid-install-dir' };
      }
      const resolvedDir = await resolveUninstallDir(
        rawDir,
        typeof body.yunaWinId === 'string' ? body.yunaWinId : '',
      );
      if (!resolvedDir.ok) {
        return { ok: false, error: resolvedDir.error };
      }
      const manifestPath =
        resolvePluginManifestPathSync(resolvedDir.dir) ?? path.join(resolvedDir.dir, 'async.plugin.json');
      return { ok: true, report: runPluginPreflightForManifest(manifestPath) };
    }

    // info 工作流列表（# 菜单消费）：已激活插件声明的 workflow + 工作区初始化状态
    case 'workspace:listWorkflows': {
      const workspaceRoot = (await resolveWindowWorkspaceRoot(yunaWinId)) ?? null;
      return {
        ok: true,
        workspaceRoot,
        workflows: listWorkflowViews(workspaceRoot),
        // info # 菜单只列已初始化工作流（未初始化需先在生态页初始化）
        activatable: listInitializedWorkflowViews(workspaceRoot),
      };
    }

    // info 激活工作流（会话级单激活）：只允许已初始化工作流，切换时覆盖旧记录
    case 'workspace:activateWorkflow': {
      const workflowId = String(payloadField(payload, 'workflowId') ?? '').trim();
      const threadId = String(payloadField(payload, 'threadId') ?? '').trim();
      if (!workflowId || !threadId) {
        return { ok: false, error: 'invalid-workflow-payload' };
      }
      const workspaceRoot = (await resolveWindowWorkspaceRoot(yunaWinId)) ?? null;
      const target = listWorkflowViews(workspaceRoot).find((view) => view.id === workflowId);
      if (!target) {
        return { ok: false, error: 'workflow-not-found' };
      }
      if (!target.initialized) {
        return { ok: false, error: 'workflow-not-initialized' };
      }
      const workflow = readActivatedWorkflowContribution(workflowId);
      if (!workflow) {
        return { ok: false, error: 'workflow-contribution-missing' };
      }
      const replaced = activateWorkflow({
        threadId,
        workflow,
        ...(typeof payloadField(payload, 'phase') === 'string'
          ? { phase: String(payloadField(payload, 'phase')) }
          : {}),
        ...(typeof payloadField(payload, 'change') === 'string'
          ? { change: String(payloadField(payload, 'change')) }
          : {}),
      });
      return { ok: true, replaced: replaced.replaced };
    }

    // info 退出工作流（清空会话激活记录）
    case 'workspace:deactivateWorkflow': {
      const threadId = String(payloadField(payload, 'threadId') ?? '').trim();
      if (!threadId) {
        return { ok: false, error: 'invalid-workflow-payload' };
      }
      return { ok: true, deactivated: deactivateWorkflow(threadId) };
    }

    // info 更新工作流阶段/变更（状态行源数据）
    case 'workspace:updateWorkflowState': {
      const threadId = String(payloadField(payload, 'threadId') ?? '').trim();
      if (!threadId) {
        return { ok: false, error: 'invalid-workflow-payload' };
      }
      const updated = updateWorkflowState({
        threadId,
        ...(typeof payloadField(payload, 'phase') === 'string'
          ? { phase: String(payloadField(payload, 'phase')) }
          : {}),
        ...(typeof payloadField(payload, 'change') === 'string'
          ? { change: String(payloadField(payload, 'change')) }
          : {}),
      });
      return { ok: true, updated };
    }

    // info 工作流初始化：执行 setup 步骤（probe 幂等），成功后写工作区启用清单
    case 'workspace:initWorkflow': {
      const workflowId = String(payloadField(payload, 'workflowId') ?? '').trim();
      if (!workflowId) {
        return { ok: false, error: 'invalid-workflow-payload' };
      }
      const workspaceRoot = await resolveWindowWorkspaceRoot(yunaWinId);
      if (!workspaceRoot) {
        return { ok: false, error: 'project-scope-requires-workspace' };
      }
      const workflow = readActivatedWorkflowContribution(workflowId);
      if (!workflow) {
        return { ok: false, error: 'workflow-contribution-missing' };
      }
      const runtimeResult = await executeWorkflowSetup({
        setup: workflow.setup,
        workflowId,
      });
      // info required 且失败：不写启用清单（该工作流在本工作区保持未初始化）
      if (runtimeResult.blocksActivation) {
        return {
          ok: false,
          error: 'workflow-setup-failed',
          detail: runtimeResult.error ?? runtimeResult.failedStepId ?? '',
          steps: runtimeResult.steps,
        };
      }
      const marked = markWorkflowInitialized(workspaceRoot, {
        id: workflowId,
        initializedAt: new Date().toISOString(),
      });
      if (!marked) {
        return { ok: false, error: 'workflow-state-write-failed', steps: runtimeResult.steps };
      }
      // info git 保存开关（可选）：stage / exclude / none
      const gitModeRaw = String(payloadField(payload, 'gitMode') ?? 'none');
      const gitMode =
        gitModeRaw === 'stage' || gitModeRaw === 'exclude' ? gitModeRaw : 'none';
      const gitResult = await applyWorkflowGitToggle({
        mode: gitMode,
        workspaceRoot,
        paths: ['.yuna/workflows.json'],
      });
      return {
        ok: true,
        steps: runtimeResult.steps,
        probeHit: runtimeResult.probeHit,
        git: gitResult.plan,
      };
    }

    // info 诊断插件（workspace:pluginDoctor 等价面）
    case 'plugins:doctor': {
      const rawDir = String(payloadField(payload, 'installDir') ?? '');
      if (!rawDir) {
        return { ok: false, error: 'invalid-install-dir' };
      }
      const resolvedDir = await resolveUninstallDir(
        rawDir,
        typeof body.yunaWinId === 'string' ? body.yunaWinId : '',
      );
      if (!resolvedDir.ok) {
        return { ok: false, error: resolvedDir.error };
      }
      return { ok: true, report: diagnosePluginDirectory(resolvedDir.dir) };
    }

    default:
      return { ok: false, error: 'invalid-action' };
  }
}
