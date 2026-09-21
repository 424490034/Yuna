// info 编码 CLI 工具安装/升级/卸载操作 hook
// info 编码 CLI 工具安装/升级/卸载 hook（busy Set 跟踪并发操作）
// info 差异：调 nodeServer API hooks（install/upgrade/remove），toast 用 antd message
import { useCallback, useState } from 'react';
import { message } from 'antd';
import { useI18n } from '../../i18n';
import {
  useInstallCodeCliTool,
  useRemoveCodeCliTool,
  useUpgradeCodeCliTool,
} from '../../apis/codeCli';

// info 安装/升级操作模式
type InstallMode = 'install' | 'upgrade';

/** 编码 CLI 工具安装/升级/卸载操作 hook */
export function useCliToolInstall() {
  // info 安装中的工具集合（Sidebar 独立展示每个工具的安装态）
  const [installingTools, setInstallingTools] = useState<Set<string>>(() => new Set());
  // info 升级中的工具集合
  const [upgradingTools, setUpgradingTools] = useState<Set<string>>(() => new Set());
  // info 最近一次安装/升级错误（记录归属工具，避免错误串到其他工具）
  const [installError, setInstallError] = useState<{ toolId: string; message: string }>();
  // info i18n 翻译函数（toast 文案国际化）
  const { t } = useI18n();
  const [, installTool] = useInstallCodeCliTool();
  const [, upgradeTool] = useUpgradeCodeCliTool();
  const [, removeTool] = useRemoveCodeCliTool();

  // info 安装/升级共用流程：标记 busy → 调后端 → 成功 toast → 清理 busy
  // info targetVersion：升级定向版本（失败重试保留原目标，沿用通用 Retry 语义）
  const runInstallTool = useCallback(
    async (toolId: string, mode: InstallMode, targetVersion?: string) => {
      const setBusy = mode === 'upgrade' ? setUpgradingTools : setInstallingTools;
      setBusy((prev) => new Set(prev).add(toolId));
      setInstallError(undefined);
      try {
        const res =
          mode === 'upgrade'
            ? await upgradeTool({ data: targetVersion ? { toolId, targetVersion } : { toolId } })
            : await installTool({ data: { toolId } });
        if (!res.data?.data?.ok) {
          throw new Error(
            res.data?.data?.message ??
              t(mode === 'upgrade' ? 'settings.codeCli.panel.upgradeFailed' : 'settings.codeCli.panel.installFailed'),
          );
        }
        message.success(
          t(
            mode === 'upgrade'
              ? 'settings.codeCli.panel.upgradeSucceeded'
              : 'settings.codeCli.panel.installSucceeded',
          ),
        );
      } catch (error) {
        const err = error as Error;
        // info 失败不弹 toast：由版本卡持久错误行展示（含详情入口），避免重复打扰
        setInstallError({ toolId, message: err.message });
        throw error;
      } finally {
        setBusy((prev) => {
          const next = new Set(prev);
          next.delete(toolId);
          return next;
        });
      }
    },
    [installTool, upgradeTool, t],
  );

  // info 安装工具
  const install = useCallback((toolId: string) => runInstallTool(toolId, 'install'), [runInstallTool]);

  // info 升级工具（定向升级到指定目标版本；失败重试沿用同一目标）
  const upgrade = useCallback(
    (toolId: string, targetVersion?: string) => runInstallTool(toolId, 'upgrade', targetVersion),
    [runInstallTool],
  );

  // info 卸载工具（失败返回 false，由调用方决定是否保留 provider 配置）
  const remove = useCallback(
    async (toolId: string): Promise<boolean> => {
      try {
        const res = await removeTool({ data: { toolId } });
        if (!res.data?.data?.ok) {
          message.error(res.data?.data?.message ?? t('settings.codeCli.panel.uninstallFailed'));
          return false;
        }
        message.success(t('settings.codeCli.panel.uninstallSucceeded'));
        return true;
      } catch {
        message.error(t('settings.codeCli.panel.uninstallFailed'));
        return false;
      }
    },
    [removeTool, t],
  );

  return {
    install,
    upgrade,
    remove,
    installingTools,
    upgradingTools,
    installError,
  };
}
