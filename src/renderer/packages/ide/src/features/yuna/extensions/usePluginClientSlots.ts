/**
 * usePluginClientSlots — 装配插件 UI 槽位（渲染层）。
 *
 * 链路：调用 plugins:getClientEntries 取已启用插件的客户端入口 →
 * U6 全套：多入口按 combo 端点单请求拉取（失败逐个回退单文件端点）→
 * 逐个激活槽位贡献 → 组件卸载时按插件回收。
 *
 * 口径：
 *   - 只有平台环境（有 yunaShell 且能取到 nodeServer 基址）才执行
 *   - 基址取 nodeServer API 前缀（getServePort + /api）：源码端点挂在 nodeServer
 *     的 /api 下，与页面自身 origin 无关（dev 下页面在 vite 源）
 *   - 单个插件激活失败只告警，不影响其他插件与宿主
 *   - isolation.style 域的插件包回传给调用方（样式 scoped 安装面）
 */
import { useEffect, useMemo, useState } from 'react';

import { getServePort } from '../../../config/setupAxios';
import { bindDshConfigFormsShell } from '../extensions/dshRuntime/dshConfigFormsBridge';
import {
  activatePluginClientSlots,
  deactivatePluginClientSlots,
} from '../extensions/pluginSlotActivator';
import { putPluginClientSource } from '../extensions/pluginClientLoader';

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
  /** 官方 dsh.client.isolation（style 域 → 样式 scoped 安装） */
  isolation?: 'script' | 'style' | 'scriptandstyle';
}

/** hook 出参（isolation 消费面） */
export interface UsePluginClientSlotsResult {
  /** 声明 style 隔离域的插件包 id 集合（dshDocumentStyles scoped 安装输入） */
  styleIsolatedOwners: ReadonlySet<string>;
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
 * @returns isolation 消费面（style 隔离插件集合）
 */
export function usePluginClientSlots(options: UsePluginClientSlotsOptions): UsePluginClientSlotsResult {
  const { shell, revision } = options;
  // info 基址只在运行时读取一次：nodeServer API 前缀（源码分发端点所在源）
  const baseUrl = useMemo(
    () => (typeof window !== 'undefined' ? `http://127.0.0.1:${getServePort()}/api` : ''),
    [],
  );
  // info style 隔离插件集合（状态态持有：本轮装配产出，供 dshDocumentStyles 订阅）
  const [styleIsolated, setStyleIsolated] = useState<ReadonlySet<string>>(new Set());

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
      if (cancelled) {
        return;
      }
      // info U-isolation：style 隔离插件集合（含 style 域的 isolation 值）
      setStyleIsolated(
        new Set(
          entries
            .filter((entry) => entry.isolation === 'style' || entry.isolation === 'scriptandstyle')
            .map((entry) => pluginIdOfEntry(entry)),
        ),
      );
      // info U6 全套 combo：多入口单请求拉取（bundle 源码缓存按 combo URL 键共享）；
      //      combo 失败（403/500/网络）时整体回退逐个单文件端点，保底不劣于旧链路
      await prefetchViaCombo(entries, baseUrl).catch(() => undefined);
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
          // info 官方 dsh.client 字段透传（模块图占位注册/预取排序；U7）
          ...(entry.inject?.length ? { inject: entry.inject } : {}),
          ...(entry.external?.length ? { external: entry.external } : {}),
          ...(entry.immediately ? { immediately: true } : {}),
          // info isolation 透传（U-isolation；激活层记录诊断面）
          ...(entry.isolation ? { isolation: entry.isolation } : {}),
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

  return { styleIsolatedOwners: styleIsolated };
}

/** 插件包身份键（combo 寻址与隔离集合共用；官方按包名，宿主用贡献键） */
function pluginIdOfEntry(entry: PluginClientEntryPayload): string {
  return entry.pluginId;
}

/**
 * combo 批量预取（U6 全套）：把全部入口编码成 items 单请求拉源码。
 *
 * 源码经 pluginClientLoader 的 URL 键缓存：这里用合成 combo URL 作缓存键预写，
 * 后续 activatePluginClientSlots 对单文件 URL 的加载会另拉一次——为让激活层
 * 直接吃到 combo 结果，combo 响应文本按每个入口的单文件 URL 分发缓存。
 *
 * @param entries 入口清单
 * @param baseUrl nodeServer API 基址
 */
async function prefetchViaCombo(entries: PluginClientEntryPayload[], baseUrl: string): Promise<void> {
  if (entries.length < 2) {
    // info 单入口无组合收益，直接走既有单文件链路
    return;
  }
  const items = entries.map((entry) => {
    const url = new URL(entry.entryUrl);
    return {
      key: entry.pluginId,
      installDir: entry.installDir,
      path: url.searchParams.get('path') ?? '',
      rev: url.searchParams.get('rev') ?? undefined,
    };
  });
  if (items.some((item) => !item.path)) {
    return;
  }
  // info combo 内容寻址 rev：与官方 comboRevision 同口径（各入口 rev 按序哈希在端点侧重算）
  const comboUrl = `${baseUrl}/ide/plugin/combo?items=${Buffer.from(
    JSON.stringify(
      items.map(({ key, installDir, path }) => ({ key, installDir, path })),
    ),
  ).toString('base64url')}`;
  const response = await fetch(comboUrl);
  if (!response.ok) {
    throw new Error(`plugin-client-combo-failed: ${response.status}`);
  }
  const script = await response.text();
  // info 官方 combo 语义：组合脚本整体求值一次完成全部 factory 注册。宿主求值面
  //      （Blob import）按单 URL 键缓存，这里把组合文本按各入口单文件 URL 预写缓存，
  //      激活层 loadPluginClientModule 即命中，不再逐个往返
  for (const entry of entries) {
    putPluginClientSource(entry.entryUrl, script);
  }
}
