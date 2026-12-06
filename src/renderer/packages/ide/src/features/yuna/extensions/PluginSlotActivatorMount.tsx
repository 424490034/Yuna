/**
 * PluginSlotActivatorMount — 插件客户端槽位全局装配挂载（渲染层）。
 *
 * 挂在 YunaWorkspace 根：不渲染任何 UI，只负责把已启用插件的客户端槽位贡献
 * 装配进槽位注册表，让 chat/sidebar/settings 各处 Outlet 与设置面板生命周期解耦。
 *
 * 口径：
 *   - 全局唯一挂载点：设置面板不再重复装配（双挂载会互踩回收对方贡献）
 *   - 插件安装/启停经 subscribePluginsChanged 触发重新装配
 *   - 非平台环境（无 yunaShell）静默跳过
 */
import { useEffect, useMemo, useState } from 'react';

import { usePluginClientSlots } from './usePluginClientSlots';

/** 插件客户端槽位全局装配挂载（返回 null 的纯逻辑组件） */
export const PluginSlotActivatorMount = (): null => {
  // info shell 全局单例（platformYunaShell 在入口模块已安装），运行时读取一次
  const shell = useMemo(() => (typeof window !== 'undefined' ? window.yunaShell ?? null : null), []);
  /** 插件变更版本号（变化时重新装配全部槽位贡献） */
  const [revision, setRevision] = useState(0);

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

  usePluginClientSlots({ shell, revision });
  return null;
};
