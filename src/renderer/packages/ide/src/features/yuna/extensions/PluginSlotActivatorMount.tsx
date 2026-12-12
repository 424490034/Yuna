/**
 * PluginSlotActivatorMount — 插件客户端槽位全局装配挂载（渲染层）。
 *
 * 挂在 YunaWorkspace 根：不渲染任何 UI，只负责把已启用插件的客户端槽位贡献
 * 装配进槽位注册表，让 chat/sidebar/settings 各处 Outlet 与设置面板生命周期解耦。
 *
 * 口径：
 *   - 全局唯一挂载点：设置面板不再重复装配（双挂载会互踩回收对方贡献）
 *   - 插件安装/启停经 subscribePluginsChanged 触发重新装配
 *   - HMR-lite（U6-lite）：周期轮询 getClientEntries，entryUrl 带 rev=mtime；
 *     文件更新后 URL 变化 → 与上次快照不一致 → 触发重新装配（激活层缓存按 URL 键自然失效）
 *   - 非平台环境（无 yunaShell）静默跳过
 *   - U-isolation：style 隔离域插件包的样式经 dshDocumentStyles scoped 安装
 */
import { useEffect, useMemo, useRef, useState } from 'react';

import { getServePort } from '../../../config/setupAxios';
import { usePluginClientSlots } from './usePluginClientSlots';
import { useDshDocumentStyles } from './dshRuntime/dshDocumentStyles';

/** rev 轮询周期（毫秒；HMR-lite 语义：文件更新到 UI 生效的最大延迟） */
const REV_POLL_INTERVAL_MS = 8000;

/** 插件客户端槽位全局装配挂载（返回 null 的纯逻辑组件） */
export const PluginSlotActivatorMount = (): null => {
  // info shell 全局单例（platformYunaShell 在入口模块已安装），运行时读取一次
  const shell = useMemo(() => (typeof window !== 'undefined' ? window.yunaShell ?? null : null), []);
  /** 插件变更版本号（变化时重新装配全部槽位贡献） */
  const [revision, setRevision] = useState(0);
  /** 上次入口清单快照（pluginId → entryUrl；rev 变化检测用） */
  const lastSnapshotRef = useRef<Map<string, string>>(new Map());
  // info U6 全套：装配产出 style 隔离插件集合（引用稳定，仅在集合内容变化时更新）
  const { styleIsolatedOwners } = usePluginClientSlots({ shell, revision });
  // info U-isolation：style 隔离样式 scoped 安装（跟随模块图变化刷新）
  useDshDocumentStyles(styleIsolatedOwners);

  useEffect(() => {
    if (!shell) {
      return;
    }
    // info 安装/启停/卸载等插件变更事件触发重新装配（激活层按插件幂等回收再注册）
    const unsubscribe = shell.subscribePluginsChanged?.(() => {
      setRevision((value) => value + 1);
    });
    return () => {
      unsubscribe?.();
    };
  }, [shell]);

  // info HMR-lite（U6-lite）：轮询对比 entryUrl（含 rev=artifactRevision），变化即重装配。
  //      主进程按 mtime+ctime+size 三元组哈希出 rev（官方 artifactRevision 口径）；文件更新 → URL 变 → 快照失配
  useEffect(() => {
    if (!shell) {
      return;
    }
    const timer = setInterval(() => {
      void (async () => {
        try {
          const result = (await shell.invoke('plugins:getClientEntries', {
            baseUrl: `http://127.0.0.1:${getServePort()}/api`,
          })) as { ok?: boolean; entries?: Array<{ pluginId: string; entryUrl: string }> };
          if (!result?.ok || !Array.isArray(result.entries)) {
            return;
          }
          const next = new Map(result.entries.map((entry) => [entry.pluginId, entry.entryUrl]));
          const previous = lastSnapshotRef.current;
          let changed = next.size !== previous.size;
          if (!changed) {
            for (const [pluginId, entryUrl] of next) {
              if (previous.get(pluginId) !== entryUrl) {
                changed = true;
                break;
              }
            }
          }
          if (changed) {
            lastSnapshotRef.current = next;
            setRevision((value) => value + 1);
          }
        } catch {
          // info 轮询失败静默（nodeServer 未就绪等）；下个周期重试
        }
      })();
    }, REV_POLL_INTERVAL_MS);
    return () => {
      clearInterval(timer);
    };
  }, [shell]);

  usePluginClientSlots({ shell, revision });
  return null;
};
