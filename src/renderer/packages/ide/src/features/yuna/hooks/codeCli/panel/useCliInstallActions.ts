// info 编码 CLI 面板安装/升级/卸载类操作（从 useCliLaunchActions 拆分，保证单文件行数达标）
// info 平移改点：卸载确认 → modal.confirm（useAntdStatic + getContainer 挂窗口容器）
import { useCallback, useRef } from 'react';
import { useI18n } from '../../../i18n';
import { useAntdStatic } from '../../../components/settings/codeCli/useAntdStatic';
import type { CodeToolMeta } from '../types';

// info 安装/升级/卸载类操作依赖集合
interface UseCliInstallActionsDeps {
  // info 目标工具 id（视图模型绑定）
  toolId: string;
  // info 是否 DSH 工具（卸载前先停止托管服务）
  isDeepSeekHarnessTool: boolean;
  // info DSH 停止回调（返回是否停止成功；失败则中止卸载）
  deepSeekHarnessStop: () => Promise<boolean>;
  // info 是否 Hermes 工具（卸载前先停止 Dashboard 服务）
  isHermesTool: boolean;
  // info Hermes 停止回调（返回是否停止成功；失败则中止卸载）
  hermesDashboardStop: () => Promise<boolean>;
  // info 当前工具元信息（卸载确认弹窗标题展示）
  activeMeta: CodeToolMeta | undefined;
  // info 手动刷新配置
  refreshConfigs: () => Promise<void>;
  // info 安装工具
  install: (toolId: string) => Promise<void>;
  // info 升级工具（可定向版本）
  upgrade: (toolId: string, targetVersion?: string) => Promise<void>;
  // info 卸载工具（返回是否成功）
  remove: (toolId: string) => Promise<boolean>;
  // info 弹窗挂载容器获取函数（未提供时走 antd App 默认容器）
  getContainer?: () => HTMLElement | null;
}

// info 安装/升级/卸载类操作 hook
export function useCliInstallActions(deps: UseCliInstallActionsDeps) {
  const {
    toolId,
    isDeepSeekHarnessTool,
    deepSeekHarnessStop,
    isHermesTool,
    hermesDashboardStop,
    activeMeta,
    refreshConfigs,
    install,
    upgrade,
    remove,
    getContainer,
  } = deps;

  // info 上下文化 modal 句柄（替代旧 components/confirm）
  const { modal } = useAntdStatic();
  // info i18n 翻译函数（卸载确认弹窗可见文案）
  const { t } = useI18n();
  // info modal 以 ref 持有，避免回调依赖随渲染重建
  const modalRef = useRef(modal);
  modalRef.current = modal;

  // info 安装工具并刷新配置（无论成败都刷新：成功 → installed；失败 → error；超时后端仍装 → installing 供卡片展示）
  const handleInstall = useCallback(async () => {
    try {
      await install(toolId);
    } catch {
      // info 错误已由 installError 内存态 + 版本卡持久错误行展示，不再向上冒泡
    } finally {
      void refreshConfigs().catch(() => undefined);
    }
  }, [toolId, install, refreshConfigs]);

  // info 升级工具并刷新配置（无论成败都刷新，与安装保持一致；携带目标版本定向升级）
  const handleUpgrade = useCallback(
    async (targetVersion?: string) => {
      try {
        await upgrade(toolId, targetVersion);
      } catch {
        // info 错误已由 installError 内存态 + 版本卡持久错误行展示，不再向上冒泡
      } finally {
        void refreshConfigs().catch(() => undefined);
      }
    },
    [toolId, upgrade, refreshConfigs],
  );

  // info 卸载工具（确认后执行并刷新配置；DSH/Hermes 卸载前先停止托管服务）
  const handleRemove = useCallback(() => {
    modalRef.current.confirm({
      title: t('settings.codeCli.panel.uninstallTitle', { tool: activeMeta?.label ?? toolId }),
      content: t('settings.codeCli.panel.uninstallConfirmDesc'),
      okText: t('settings.codeCli.panel.uninstallOkText'),
      okType: 'danger',
      cancelText: t('settings.codeCli.panel.cancelText'),
      // info 挂载到当前窗口容器内，避免被其他窗口遮挡
      getContainer: getContainer?.() ?? undefined,
      onOk: async () => {
        // info DSH/Hermes 卸载前先停止服务，停止失败（服务仍占用）则中止卸载，避免残留进程
        if (isDeepSeekHarnessTool && !(await deepSeekHarnessStop())) {
          return;
        }
        if (isHermesTool && !(await hermesDashboardStop())) {
          return;
        }
        const ok = await remove(toolId);
        if (ok) {
          await refreshConfigs();
        }
      },
    });
  }, [
    activeMeta?.label,
    toolId,
    isDeepSeekHarnessTool,
    deepSeekHarnessStop,
    isHermesTool,
    hermesDashboardStop,
    remove,
    refreshConfigs,
    getContainer,
    t,
  ]);

  return { handleInstall, handleUpgrade, handleRemove };
}
