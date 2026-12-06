/**
 * usePluginClientSlots — 装配插件 UI 槽位（渲染层）。
 *
 * 链路：调用 plugins:getClientEntries 取已启用插件的客户端入口 →
 * 逐个激活槽位贡献 → 组件卸载时按插件回收。
 *
 * 口径：
 *   - 只有平台环境（有 yunaShell 且能取到 nodeServer 基址）才执行
 *   - 基址取 nodeServer API 前缀（getServePort + /api）：源码端点 /ide/plugin/file
 *     挂在 nodeServer 的 /api 下，与页面自身 origin 无关（dev 下页面在 vite 源）
 *   - 单个插件激活失败只告警，不影响其他插件与宿主
 */
import { useEffect, useMemo } from 'react';

import { getServePort } from '../../../config/setupAxios';
import { bindDshConfigFormsShell } from '../extensions/dshRuntime/dshConfigFormsBridge';
import {
  activatePluginClientSlots,
  deactivatePluginClientSlots,
} from '../extensions/pluginSlotActivator';

/** 平台 shell 类型 */
type ShellApi = NonNullable<Window['yunaShell']>;

/** 客户端入口视图（与主进程 PluginClientEntryView 同形） */
export interface PluginClientEntryPayload {
  /** 插件 id（贡献键） */
  pluginId: string;
  /** 插件展示名 */
  pluginName: string;
  /** 安装目录 */
  installDir: string;
  /** 客户端入口源码地址 */
  entryUrl: string;
  /** 声明槽位 */
  declaredSlots: string[];
}

/** hook 入参 */
export interface UsePluginClientSlotsOptions {
  /** 平台 shell（null 表示非平台环境，不执行） */
  shell: ShellApi | null;
  /** 插件变更版本号（变化时重新装配） */
  revision: number;
}

/**
 * 装配插件客户端槽位
 *
 * @param options shell 与刷新版本
 */
export function usePluginClientSlots(options: UsePluginClientSlotsOptions): void {
  const { shell, revision } = options;
  // info 基址只在运行时读取一次：nodeServer API 前缀（源码分发端点所在源）
  const baseUrl = useMemo(
    () => (typeof window !== 'undefined' ? `http://127.0.0.1:${getServePort()}/api` : ''),
    [],
  );

  useEffect(() => {
    if (!shell || !baseUrl) {
      return;
    }
    // info configForms 服务数据面依赖 shell（plugins:getConfig/saveConfig RPC）：激活前绑定
    bindDshConfigFormsShell(shell);
    let cancelled = false;
    const activated: string[] = [];

    const run = async () => {
      let entries: PluginClientEntryPayload[] = [];
      try {
        const result = (await shell.invoke('plugins:getClientEntries', { baseUrl })) as {
          ok?: boolean;
          entries?: PluginClientEntryPayload[];
        };
        entries = result?.ok && Array.isArray(result.entries) ? result.entries : [];
      } catch {
        return;
      }
      for (const entry of entries) {
        if (cancelled) {
          return;
        }
        const activation = await activatePluginClientSlots({
          pluginId: entry.pluginId,
          entryUrl: entry.entryUrl,
          declaredSlots: entry.declaredSlots,
        });
        if (activation.ok) {
          activated.push(entry.pluginId);
        }
      }
    };

    void run();

    return () => {
      cancelled = true;
      // info 卸载时按插件回收全部槽位贡献，避免残留指向已卸载插件
      for (const pluginId of activated) {
        deactivatePluginClientSlots(pluginId);
      }
    };
  }, [shell, baseUrl, revision]);
}
