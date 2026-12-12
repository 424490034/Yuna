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
  /** 官方 dsh.client.inject 包名依赖边 */
  inject?: string[];
  /** 官方 dsh.client.external 精确模块表请求 */
  external?: string[];
  /** 官方 dsh.client.immediately 一阶段预取 */
  immediately?: boolean;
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
      // info 官方 immediately 一阶段预取语义（U7）：声明了 immediately 的 bundle 先行激活
      //      （引导层先于常规序；官方语义是模块图预取，宿主以激活顺序 lite 等价）
      const ordered = [...entries].sort(
        (a, b) => Number(b.immediately === true) - Number(a.immediately === true),
      );
      for (const entry of ordered) {
        if (cancelled) {
          return;
        }
        const activation = await activatePluginClientSlots({
          pluginId: entry.pluginId,
          entryUrl: entry.entryUrl,
          declaredSlots: entry.declaredSlots,
          // info 官方 dsh.client 四字段透传（模块图占位注册/预取排序；U7）
          ...(entry.inject?.length ? { inject: entry.inject } : {}),
          ...(entry.external?.length ? { external: entry.external } : {}),
          ...(entry.immediately ? { immediately: true } : {}),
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
