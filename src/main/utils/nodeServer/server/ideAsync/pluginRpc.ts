/**
 * pluginRpc — /ide/plugin/rpc 入口：IDE 插件容器管理
 *
 * 9 通道对齐渲染层 SettingsPluginsPanel 消费契约：
 * getState/getRuntimeState/addMarketplace/refreshMarketplace/removeMarketplace/
 * install/setEnabled/uninstall/pickUserDirectory/setUserDirectory
 */
import { dialog } from 'electron';
import path from 'node:path';
import fs from 'node:fs/promises';
import type { LogicFuncProps } from '../../router';
import { broadcastToYunaWindows, getYunaWindowById } from '../../../routerWin/ide/yunaAppWindow';
import {
  addLocalMarketplace,
  buildPluginRuntimeState,
  getPluginPanelState,
  getProjectPluginsRoot,
  getUserPluginsRoot,
  installPluginFromDirectory,
  removeMarketplace,
  setPluginEnabled,
  setUserPluginsRoot,
  uninstallPlugin,
} from '../../../aiRuntime/ide/plugins/PluginManagerService';

export type IdePluginRpcReq = {
  action?: string;
  yunaWinId?: string;
  payload?: Record<string, unknown>;
};

export type IdePluginRpcResp = {
  ok: boolean;
  error?: string;
  [key: string]: unknown;
};

type Props = LogicFuncProps<IdePluginRpcReq, IdePluginRpcResp>;

/** 读取 payload 字段（宽松对象访问） */
function payloadField(payload: Record<string, unknown>, key: string): unknown {
  return payload ? payload[key] : undefined;
}

/** 广播插件变更到全部存活 IDE 窗口（渲染层 subscribePluginsChanged 刷新） */
const PLUGINS_CHANGED_CHANNEL = 'yuna-shell:pluginsChanged';

function broadcastPluginsChanged(): void {
  broadcastToYunaWindows(PLUGINS_CHANGED_CHANNEL);
}

/** /ide/plugin/rpc 入口 */
export default async function (props: Props): Promise<IdePluginRpcResp> {
  const body = (props?.requestBody?.body ?? {}) as Record<string, unknown>;
  const action = typeof body.action === 'string' ? body.action : '';
  const payload = (body.payload ?? {}) as Record<string, unknown>;

  switch (action) {
    // info 面板状态（installed + marketplaces + 目录配置）
    case 'plugins:getState': {
      const state = await getPluginPanelState();
      return { ok: true, ...state };
    }

    // info 运行态（启用插件的技能/命令聚合）
    case 'plugins:getRuntimeState': {
      const runtime = await buildPluginRuntimeState();
      return { ok: true, ...runtime };
    }

    // info 添加本地目录市场
    case 'plugins:addMarketplace': {
      const input = String(payloadField(payload, 'input') ?? '').trim();
      if (!input) {
        return { ok: false, error: 'invalid-input' };
      }
      // info 仅接受本地目录（存在性校验）；github/git/url 源列二期
      const abs = path.resolve(input);
      try {
        const stat = await fs.stat(abs);
        if (!stat.isDirectory()) {
          return { ok: false, error: 'not-a-directory' };
        }
      } catch {
        return { ok: false, error: 'path-not-found' };
      }
      const r = await addLocalMarketplace(abs);
      if (!r.ok) {
        return { ok: false, error: r.error };
      }
      broadcastPluginsChanged();
      return { ok: true, name: r.name };
    }

    // info 刷新市场（校验存在 → 重读清单（listMarketplaces 每次读盘）→ 广播面板刷新）
    case 'plugins:refreshMarketplace': {
      const name = String(payloadField(payload, 'name') ?? '');
      if (!name) {
        return { ok: false, error: 'invalid-name' };
      }
      const { getPluginPanelState, refreshMarketplaces } = await import(
        '../../../aiRuntime/ide/plugins/PluginManagerService'
      );
      const count = await refreshMarketplaces();
      const state = await getPluginPanelState();
      const target = state.marketplaces.find((m) => m.name === name);
      if (!target) {
        return { ok: false, error: 'marketplace-not-found' };
      }
      broadcastPluginsChanged();
      // info 市场清单读失败时 error 视图带错误码（成功读取为 null）
      const viewError = typeof target.error === 'string' ? target.error : undefined;
      return { ok: true, pluginCount: count, error: viewError };
    }

    // info 移除市场
    case 'plugins:removeMarketplace': {
      const name = String(payloadField(payload, 'name') ?? '');
      const removed = await removeMarketplace(name);
      if (!removed) {
        return { ok: false, error: 'marketplace-not-found' };
      }
      broadcastPluginsChanged();
      return { ok: true };
    }

    // info 安装插件（一期：市场清单项 source 指向本地目录，或直装目录）
    case 'plugins:install': {
      const marketplaceName = String(payloadField(payload, 'marketplaceName') ?? '');
      const pluginName = String(payloadField(payload, 'pluginName') ?? '');
      const scope = String(payloadField(payload, 'scope') ?? 'user');
      if (!pluginName) {
        return { ok: false, error: 'invalid-install-payload' };
      }
      // info 市场安装：在市场根目录下找 <pluginName> 子目录（含 async.plugin.json）
      let sourceDir: string | null = null;
      if (marketplaceName) {
        const state = await getPluginPanelState();
        const market = state.marketplaces.find((m) => m.name === marketplaceName);
        if (market && typeof market.installLocation === 'string') {
          sourceDir = path.join(market.installLocation, pluginName);
        }
      } else {
        sourceDir = pluginName;
      }
      if (!sourceDir) {
        return { ok: false, error: 'marketplace-not-found' };
      }
      try {
        await fs.access(sourceDir);
      } catch {
        return { ok: false, error: 'plugin-source-not-found' };
      }
      // info project 域直接透传（服务层无工作区时报 project-scope-requires-workspace）
      const r = await installPluginFromDirectory(sourceDir, scope === 'project' ? 'project' : 'user');
      if (!r.ok) {
        return { ok: false, error: r.error };
      }
      broadcastPluginsChanged();
      return { ok: true };
    }

    // info 启停插件
    case 'plugins:setEnabled': {
      const installDir = String(payloadField(payload, 'installDir') ?? '');
      const enabled = payloadField(payload, 'enabled') === true;
      if (!installDir) {
        return { ok: false, error: 'invalid-install-dir' };
      }
      await setPluginEnabled(installDir, enabled);
      broadcastPluginsChanged();
      return { ok: true };
    }

    // info 卸载插件（删目录 + 清记录）
    case 'plugins:uninstall': {
      const installDir = String(payloadField(payload, 'installDir') ?? '');
      if (!installDir) {
        return { ok: false, error: 'invalid-install-dir' };
      }
      // info 安全校验：仅允许卸载用户/项目插件根内的目录（project 域安装的插件也要能卸载）
      const userRoot = path.resolve(getUserPluginsRoot());
      const projectRoot = await getProjectPluginsRoot();
      const resolved = path.resolve(installDir);
      const insideUserRoot = resolved.startsWith(userRoot);
      const insideProjectRoot = projectRoot ? resolved.startsWith(path.resolve(projectRoot)) : false;
      if (!insideUserRoot && !insideProjectRoot) {
        return { ok: false, error: 'install-dir-outside-plugins-root' };
      }
      const r = await uninstallPlugin(resolved);
      if (!r.ok) {
        return { ok: false, error: r.error };
      }
      broadcastPluginsChanged();
      return { ok: true };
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

    default:
      return { ok: false, error: 'invalid-action' };
  }
}
