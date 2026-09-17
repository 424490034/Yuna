// info 编码 CLI 工具版本状态卡组件（安装/升级/卸载 + gateway 模式）
// info 差异：无 mise source/applicationStatus 字段（简化），OpenClaw 工具以 gateway 模式渲染（启停 + 仪表盘）
import { useId, useMemo } from 'react';
import { Tag } from 'antd';
import { ArrowUpOutlined } from '@ant-design/icons';
import { CLI_TOOLS, CUSTOM_TOOL_ICON } from './cliTools';
import type { VersionStatusCardProps } from './versionCard.types';
import { useI18n } from '../../../i18n';
import { useInstallProgress } from './useInstallProgress';
import { GatewayCard } from './GatewayCard';
import { CardActions } from './versionCard.actions';
import { ErrorRowView, ProgressRow } from './versionCard.rows';
import {
  CardHeader,
  CardWrapper,
  FactBadgeDanger,
  FactBadgeWarning,
  FactHintRow,
  InfoArea,
  NameRow,
  ToolIcon,
  ToolName,
  UpToDateBadge,
  UpgradeVersion,
  VersionRow,
  VersionText,
} from './versionCard.styles';

/** 编码 CLI 工具版本状态卡组件 */
export function VersionStatusCard({
  toolId,
  toolName,
  status,
  onInstall,
  onUpgrade,
  onRemove,
  onLaunch,
  onStop,
  onOpenWebUi,
  isInstalling = false,
  isUpgrading = false,
  canLaunch = false,
  launching = false,
  running = false,
  stopping = false,
  launchDisabledHint,
  installError,
  onShowError,
  gatewayMode = false,
  gatewayRunning = false,
  gatewayBusy = false,
  onOpenDashboard,
}: VersionStatusCardProps) {
  // info 组件可见文案
  const { t } = useI18n();
  // info 工具图标组件（按工具 ID 从常量表查找；自定义工具无条目时兜底通用图标）
  const toolIcon = useMemo(
    () => CLI_TOOLS.find((tool) => tool.value === toolId)?.icon ?? CUSTOM_TOOL_ICON,
    [toolId],
  );
  // info 图标组件大写命名，满足 JSX 组件渲染要求
  const IconComponent = toolIcon;
  // info 是否已安装
  const isInstalled = status.installed;
  // info 是否可升级（已安装且有新版）
  const canUpgrade = isInstalled && status.canUpgrade;
  // info 安装/升级忙态
  const busy = isInstalling || isUpgrading;
  // info 安装/升级模拟进度（本窗口发起）
  const { installPercent, justCompleted, lastOpModeRef } = useInstallProgress(
    busy,
    isUpgrading,
    installError,
  );
  // info 启动按钮禁用提示文案的锚点 id（aria-describedby 关联读屏文本）
  const launchDisabledHintId = useId();
  // info 启动按钮不可用（未运行且不可启动）
  const launchUnavailable = !running && !canLaunch;
  // info 卸载阻断：conflict 多版本并存或存在依赖者时禁用（阻断文案优先依赖说明）
  const blockRemove = status.applicationFact?.status === 'conflict' || !!status.uninstallBlockReason;
  // info 卸载阻断原因（依赖说明优先，conflict 兜底）
  const removeBlockReason =
    status.uninstallBlockReason ??
    (blockRemove ? t('settings.codeCli.version.conflictRemoveBlock') : undefined);

  // info gateway 模式（OpenClaw 工具：不走安装/版本链路，渲染启停 + 仪表盘）
  if (gatewayMode) {
    return (
      <GatewayCard
        toolId={toolId}
        toolName={toolName}
        onLaunch={onLaunch}
        onStop={onStop}
        gatewayRunning={gatewayRunning}
        gatewayBusy={gatewayBusy}
        onOpenDashboard={onOpenDashboard}
      />
    );
  }

  // info 展示错误：内存态优先（本次操作实时失败），否则取后端持久化的 installError（重启后仍可见）
  const displayError = installError ?? status.installError;
  // info 后台安装中：非本窗口发起但后端仍处于 installing/updating（如上次请求超时遗留），提供重试入口修正状态
  const backgroundInstalling =
    !busy && (status.installStatus === 'installing' || status.installStatus === 'updating');

  return (
    <CardWrapper>
      <CardHeader>
        <ToolIcon>{IconComponent ? <IconComponent /> : null}</ToolIcon>
        <InfoArea>
          <NameRow>
            <ToolName>{toolName}</ToolName>
            {status.isSystemInstalled && (
              // info 系统已有安装标签（只读：不升级/不卸载，title 说明来源）
              <Tag color="default" title={t('settings.codeCli.version.systemTagTitle')}>
                {t('settings.codeCli.version.systemTag')}
              </Tag>
            )}
            {isInstalled && !canUpgrade && !status.isSystemInstalled && !displayError && (
              <UpToDateBadge>{t('settings.codeCli.version.upToDate')}</UpToDateBadge>
            )}
            {status.applicationFact?.status === 'broken' && (
              // info 安装异常徽标（应用事实：安装残留/二进制损坏）
              <FactBadgeWarning>{t('settings.codeCli.version.badgeBroken')}</FactBadgeWarning>
            )}
            {status.applicationFact?.status === 'conflict' && (
              // info 多版本并存徽标（应用事实：多版本残留，需手动清理）
              <FactBadgeDanger>{t('settings.codeCli.version.badgeConflict')}</FactBadgeDanger>
            )}
          </NameRow>
          <VersionRow>
            {status.isSystemInstalled ? (
              // info 系统安装：不展示托管版本号，仅提示来源
              <span>{t('settings.codeCli.version.installedViaSystem')}</span>
            ) : isInstalled ? (
              // info 已安装：展示当前版本号
              status.current && <VersionText>v{status.current}</VersionText>
            ) : (
              // info 未安装：展示最新版本号
              status.latest && (
                <>
                  <span>{t('settings.codeCli.version.latestLabel')}</span>
                  <VersionText>v{status.latest}</VersionText>
                </>
              )
            )}
            {canUpgrade && (
              // info 可升级：展示可升级版本号
              <UpgradeVersion>
                <ArrowUpOutlined />
                v{status.latest}
              </UpgradeVersion>
            )}
          </VersionRow>
        </InfoArea>
        <CardActions
          visible={{ isInstalled, canUpgrade, isSystemInstalled: !!status.isSystemInstalled, launchUnavailable, running, backgroundInstalling, hasDisplayError: !!displayError, showOpenWebUi: !!onOpenWebUi }}
          handlers={{ onInstall, onUpgrade, onRemove, onLaunch, onStop, onOpenWebUi }}
          busyState={{ busy, isInstalling, isUpgrading, launching, stopping }}
          launchDisabledHint={launchDisabledHint}
          removeBlockReason={blockRemove ? removeBlockReason : undefined}
          latest={status.latest}
          launchDisabledHintId={launchDisabledHintId}
          toolName={toolName}
        />
      </CardHeader>
      {isInstalling && (
        // info 本窗口安装中：模拟进度条 + 提示文案
        <ProgressRow percent={Math.round(installPercent)} status="active" text={t('settings.codeCli.version.installingText')} />
      )}
      {isUpgrading && (
        // info 本窗口升级中：模拟进度条 + 提示文案
        <ProgressRow percent={Math.round(installPercent)} status="active" text={t('settings.codeCli.version.upgradingText')} />
      )}
      {justCompleted && (
        // info 本次安装/升级成功收尾：进度条走到 100%，短暂展示完成文案后消失
        <ProgressRow
          percent={100}
          status="success"
          text={
            lastOpModeRef.current === 'upgrade'
              ? t('settings.codeCli.version.upgradeDone')
              : t('settings.codeCli.version.installDone')
          }
        />
      )}
      {backgroundInstalling && (
        // info 后台安装/升级中：活动条纹进度条（无明确百分比），提示任务仍在进行并提供重试
        <ProgressRow
          percent={100}
          status="active"
          hideInfo
          text={
            status.installStatus === 'updating'
              ? t('settings.codeCli.version.backgroundUpdatingText')
              : t('settings.codeCli.version.backgroundInstallingText')
          }
        />
      )}
      {displayError && !busy && (
        // info 安装失败提示（点击打开完整错误详情；内容来自后端持久化失败原因）
        <ErrorRowView error={displayError} onShowError={onShowError} />
      )}
      {status.applicationFact?.status === 'broken' && (
        // info 安装异常提示（应用事实：安装残留，建议重装恢复完整功能）
        <FactHintRow>{t('settings.codeCli.version.brokenHint')}</FactHintRow>
      )}
      {status.applicationFact?.status === 'conflict' && (
        // info 多版本并存提示（应用事实：需手动清理）
        <FactHintRow $danger>{t('settings.codeCli.version.conflictHint')}</FactHintRow>
      )}
    </CardWrapper>
  );
}
