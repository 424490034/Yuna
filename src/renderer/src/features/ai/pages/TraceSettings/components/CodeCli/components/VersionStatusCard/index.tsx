// info 编码 CLI 工具版本状态卡组件（安装/升级/卸载 + gateway 模式）
// info 差异：无 mise source/applicationStatus 字段（简化），OpenClaw 工具以 gateway 模式渲染（启停 + 仪表盘）
import { useId, useMemo } from 'react';
import { Button, Tag, Tooltip } from 'antd';
import {
  ArrowUpOutlined,
  CaretRightOutlined,
  DeleteOutlined,
  DesktopOutlined,
  DownloadOutlined,
  ExclamationCircleOutlined,
  StopOutlined,
} from '@ant-design/icons';
import { CLI_TOOLS, CUSTOM_TOOL_ICON } from '../../constants/cliTools';
import type { VersionStatus } from '../../types';
import { GatewayCard } from './GatewayCard';
import {
  Actions,
  CardHeader,
  CardWrapper,
  ErrorRow,
  FactBadgeDanger,
  FactBadgeWarning,
  FactHintRow,
  InfoArea,
  InstallingRow,
  NameRow,
  SrOnly,
  ToolIcon,
  ToolName,
  UpToDateBadge,
  UpgradeVersion,
  VersionRow,
  VersionText,
  ViewDetail,
} from './styles';

// info 版本状态卡接口
export interface VersionStatusCardProps {
  // info 工具 ID
  toolId: string;
  // info 工具名称
  toolName: string;
  // info 版本状态
  status: VersionStatus;
  // info 安装回调
  onInstall?: () => void;
  // info 升级回调
  onUpgrade?: () => void;
  // info 卸载回调
  onRemove?: () => void;
  // info 启动回调
  onLaunch?: () => void;
  // info 停止回调
  onStop?: () => void;
  // info 打开 Web UI 回调（DSH 运行态展示；若无则不渲染该按钮）
  onOpenWebUi?: () => void;
  // info 是否安装中
  isInstalling?: boolean;
  // info 是否升级中
  isUpgrading?: boolean;
  // info 是否可启动（未选择模型时不可启动）
  canLaunch?: boolean;
  // info 是否启动中
  launching?: boolean;
  // info 是否运行中
  running?: boolean;
  // info 是否停止中
  stopping?: boolean;
  // info 启动按钮禁用提示
  launchDisabledHint?: string;
  // info 最近一次安装/升级错误信息
  installError?: string;
  // info 查看错误详情回调（打开 BinaryInstallErrorDialog）
  onShowError?: () => void;
  // info gateway 模式（OpenClaw 工具：不走安装/版本链路，渲染启停 + 仪表盘）
  gatewayMode?: boolean;
  // info gateway 运行中
  gatewayRunning?: boolean;
  // info gateway 忙碌（启动/停止中）
  gatewayBusy?: boolean;
  // info 打开仪表盘回调
  onOpenDashboard?: () => void;
}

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
  // info 启动按钮禁用提示文案的锚点 id（aria-describedby 关联读屏文本）
  const launchDisabledHintId = useId();
  // info 启动按钮不可用（未运行且不可启动）
  const launchUnavailable = !running && !canLaunch;
  // info 卸载阻断：conflict 多版本并存或存在依赖者时禁用（阻断文案优先依赖说明）
  const blockRemove = status.applicationFact?.status === 'conflict' || !!status.uninstallBlockReason;
  const removeBlockReason =
    status.uninstallBlockReason ??
    (status.applicationFact?.status === 'conflict' ? '检测到多版本并存，无法安全卸载，请手动清理' : undefined);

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

  return (
    <CardWrapper>
      <CardHeader>
        <ToolIcon>{IconComponent ? <IconComponent /> : null}</ToolIcon>
        <InfoArea>
          <NameRow>
            <ToolName>{toolName}</ToolName>
            {status.isSystemInstalled && (
              // info 系统已有安装标签（只读：不升级/不卸载，title 说明来源）
              <Tag color="default" title="系统 PATH 已有安装，由系统管理版本">
                系统
              </Tag>
            )}
            {isInstalled && !canUpgrade && !status.isSystemInstalled && !displayError && (
              <UpToDateBadge>已是最新</UpToDateBadge>
            )}
            {status.applicationFact?.status === 'broken' && (
              // info 安装异常徽标（应用事实：安装残留/二进制损坏）
              <FactBadgeWarning>安装异常</FactBadgeWarning>
            )}
            {status.applicationFact?.status === 'conflict' && (
              // info 多版本并存徽标（应用事实：多版本残留，需手动清理）
              <FactBadgeDanger>多版本并存</FactBadgeDanger>
            )}
          </NameRow>
          <VersionRow>
            {status.isSystemInstalled ? (
              // info 系统安装：不展示托管版本号，仅提示来源
              <span>已安装（系统）</span>
            ) : isInstalled ? (
              // info 已安装：展示当前版本号
              status.current && <VersionText>v{status.current}</VersionText>
            ) : (
              // info 未安装：展示最新版本号
              status.latest && (
                <>
                  <span>最新版本</span>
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
        <Actions>
          {isInstalled && canUpgrade && (
            // info 升级按钮（仅已安装且可升级时展示）
            <Button
              size="small"
              icon={<ArrowUpOutlined />}
              onClick={onUpgrade}
              disabled={busy}
            >
              {isUpgrading ? '升级中' : '升级'}
            </Button>
          )}
          {isInstalled && onRemove && !status.isSystemInstalled && (
            // info 卸载按钮（系统安装不受托管，不渲染；阻断时禁用并展示 tooltip 说明）
            <Tooltip title={blockRemove ? removeBlockReason : undefined}>
              <Button
                type="text"
                size="small"
                danger
                icon={<DeleteOutlined />}
                onClick={onRemove}
                disabled={busy || blockRemove}
                aria-label={`卸载 ${toolName}`}
                title={blockRemove ? removeBlockReason : `卸载 ${toolName}`}
              />
            </Tooltip>
          )}
          {isInstalled && (
            // info 启动/停止按钮（未选择模型时禁用并提示；有提示时用 aria-disabled 保持可聚焦供读屏读取）
            <Tooltip title={launchUnavailable && launchDisabledHint ? launchDisabledHint : undefined}>
              <Button
                size="small"
                type={running ? 'default' : 'primary'}
                icon={running ? <StopOutlined /> : <CaretRightOutlined />}
                onClick={launchUnavailable ? undefined : running ? onStop : onLaunch}
                loading={running ? stopping : launching}
                disabled={busy || (launchUnavailable && !launchDisabledHint)}
                aria-disabled={launchUnavailable && launchDisabledHint ? true : undefined}
                aria-describedby={
                  launchUnavailable && launchDisabledHint ? launchDisabledHintId : undefined
                }
              >
                {running ? '停止' : '启动'}
              </Button>
            </Tooltip>
          )}
          {launchUnavailable && launchDisabledHint && (
            // info 屏幕阅读器提示文案（视觉隐藏，读屏可读）
            <SrOnly id={launchDisabledHintId}>{launchDisabledHint}</SrOnly>
          )}
          {isInstalled && running && onOpenWebUi && (
            // info 打开 Web UI 按钮（DSH 运行态）
            <Button size="small" icon={<DesktopOutlined />} onClick={onOpenWebUi}>
              打开 Web UI
            </Button>
          )}
          {!isInstalled && (
            // info 安装/重试按钮（未安装或安装失败时展示；失败后文案为重试）
            <Button
              type="primary"
              size="small"
              icon={<DownloadOutlined />}
              onClick={onInstall}
              loading={isInstalling}
              disabled={isUpgrading}
            >
              {displayError ? '重试' : '安装'}
            </Button>
          )}
        </Actions>
      </CardHeader>
      {isInstalling && <InstallingRow>正在安装，请稍候…</InstallingRow>}
      {isUpgrading && <InstallingRow>正在升级，请稍候…</InstallingRow>}
      {displayError && !busy && (
        // info 安装失败提示（点击打开完整错误详情；内容来自后端持久化失败原因）
        <ErrorRow onClick={onShowError} title="查看完整错误详情">
          <ExclamationCircleOutlined /> 安装失败：{displayError}
          <ViewDetail>查看详情</ViewDetail>
        </ErrorRow>
      )}
      {status.applicationFact?.status === 'broken' && (
        // info 安装异常提示（应用事实：安装残留，建议重装恢复完整功能）
        <FactHintRow>检测到安装残留，建议重装以恢复完整功能</FactHintRow>
      )}
      {status.applicationFact?.status === 'conflict' && (
        // info 多版本并存提示（应用事实：需手动清理）
        <FactHintRow $danger>检测到多版本并存，请手动清理</FactHintRow>
      )}
    </CardWrapper>
  );
}
