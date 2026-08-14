// info 编码 CLI 工具版本状态卡组件（安装/升级/卸载 + gateway 模式）
// info 差异：无 mise source/applicationStatus 字段（简化），OpenClaw 工具以 gateway 模式渲染（启停 + 仪表盘）
import { useMemo } from 'react';
import styled from 'styled-components';
import { Button, Tooltip } from 'antd';
import {
  ArrowUpOutlined,
  CaretRightOutlined,
  DeleteOutlined,
  DownloadOutlined,
  DesktopOutlined,
  StopOutlined,
} from '@ant-design/icons';
import { CodeCli } from '../../../../../../../../../shared/types/codeCli';
import { Color } from '../../../../../../../styles/Color';
import { FontSize } from '../../../../../../../styles/FontSize';
import { FontWeight } from '../../../../../../../styles/FontWeight';
import { CLI_TOOLS } from '../constants/cliTools';
import type { VersionStatus } from '../types';

// info 版本状态卡接口
export interface VersionStatusCardProps {
  // info 工具 ID
  toolId: CodeCli;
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

// info 卡片容器
const CardWrapper = styled.div`
  border: 1px solid ${Color.BorderColorTwo};
  border-radius: 12px;
  background: ${Color.WhiteBg};
  padding: 16px 20px;
`;

// info 卡片头部行
const CardHeader = styled.div`
  display: flex;
  align-items: center;
  gap: 12px;
`;

// info 工具图标容器
const ToolIcon = styled.span`
  display: flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
  width: 28px;
  height: 28px;
  color: ${Color.Primary};
  font-size: ${FontSize.Large};
`;

// info 名称与版本信息区
const InfoArea = styled.div`
  flex: 1;
  min-width: 0;
`;

// info 工具名称行
const NameRow = styled.div`
  display: flex;
  align-items: center;
  gap: 8px;
`;

// info 工具名称
const ToolName = styled.span`
  font-size: ${FontSize.Medium};
  font-weight: ${FontWeight.SemiBold};
  color: ${Color.TextColor};
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
`;

// info 已是最新徽标
const UpToDateBadge = styled.span`
  flex-shrink: 0;
  padding: 1px 6px;
  border-radius: 4px;
  font-size: ${FontSize.XXSmall};
  color: ${Color.Success};
  background: ${Color.SuccessBg};
`;

// info 版本信息行
const VersionRow = styled.div`
  display: flex;
  align-items: center;
  gap: 6px;
  margin-top: 4px;
  font-size: ${FontSize.XSmall};
  color: ${Color.TextSecondary};
`;

// info 版本号（等宽字体）
const VersionText = styled.span`
  font-family: monospace;
`;

// info 可升级版本号（警告色高亮）
const UpgradeVersion = styled.span`
  display: flex;
  align-items: center;
  gap: 4px;
  font-family: monospace;
  color: ${Color.Warning};
`;

// info 操作按钮区
const Actions = styled.div`
  display: flex;
  align-items: center;
  gap: 8px;
  flex-shrink: 0;
`;

// info 底部安装中提示
const InstallingRow = styled.div`
  margin-top: 12px;
  font-size: ${FontSize.Small};
  color: ${Color.TextSecondary};
`;

// info 底部错误提示（点击查看完整详情）
const ErrorRow = styled.div`
  margin-top: 12px;
  padding: 8px 12px;
  border-radius: 6px;
  font-size: ${FontSize.Small};
  color: ${Color.Error};
  background: ${Color.BackgroundRed};
  cursor: pointer;
`;

// info 查看详情文字
const ViewDetail = styled.span`
  margin-left: 8px;
  text-decoration: underline;
  text-underline-offset: 2px;
`;

// info gateway 状态文字（运行中高亮成功色）
const GatewayStatusText = styled.span<{ $running: boolean }>`
  margin-top: 4px;
  font-size: ${FontSize.XSmall};
  color: ${(props) => (props.$running ? Color.Success : Color.TextSecondary)};
`;

// info gateway 说明行
const GatewayHint = styled.div`
  margin-top: 12px;
  padding: 8px 12px;
  border-radius: 6px;
  font-size: ${FontSize.Small};
  color: ${Color.TextSecondary};
  background: ${Color.Background};
  line-height: 1.6;
`;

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
  // info 工具图标组件（按工具 ID 从常量表查找）
  const toolIcon = useMemo(() => CLI_TOOLS.find((tool) => tool.value === toolId)?.icon, [toolId]);
  // info 图标组件大写命名，满足 JSX 组件渲染要求
  const IconComponent = toolIcon;
  // info 是否已安装
  const isInstalled = status.installed;
  // info 是否可升级（已安装且有新版）
  const canUpgrade = isInstalled && status.canUpgrade;
  // info 安装/升级忙态
  const busy = isInstalling || isUpgrading;
  // info 启动按钮不可用（未运行且不可启动）
  const launchUnavailable = !running && !canLaunch;

  // info gateway 模式（OpenClaw）：渲染启停 + 仪表盘，不走安装/版本链路
  if (gatewayMode) {
    return (
      <CardWrapper>
        <CardHeader>
          <ToolIcon>{IconComponent ? <IconComponent /> : null}</ToolIcon>
          <InfoArea>
            <NameRow>
              <ToolName>{toolName}</ToolName>
            </NameRow>
            <GatewayStatusText $running={gatewayRunning}>
              {gatewayBusy ? '正在启动/停止…' : gatewayRunning ? '网关运行中' : '网关未运行'}
            </GatewayStatusText>
          </InfoArea>
          <Actions>
            <Button
              size="small"
              icon={<DesktopOutlined />}
              onClick={onOpenDashboard}
              disabled={!gatewayRunning}
            >
              打开仪表盘
            </Button>
            <Button
              size="small"
              type={gatewayRunning ? 'default' : 'primary'}
              icon={gatewayRunning ? <StopOutlined /> : <CaretRightOutlined />}
              onClick={gatewayRunning ? onStop : onLaunch}
              loading={gatewayBusy}
              disabled={gatewayBusy}
            >
              {gatewayRunning ? '停止' : '启动'}
            </Button>
          </Actions>
        </CardHeader>
        <GatewayHint>
          OpenClaw 网关由独立服务管理，可在此快捷启停并打开仪表盘；详细配置请前往 OpenClaw 应用。
        </GatewayHint>
      </CardWrapper>
    );
  }

  return (
    <CardWrapper>
      <CardHeader>
        <ToolIcon>{IconComponent ? <IconComponent /> : null}</ToolIcon>
        <InfoArea>
          <NameRow>
            <ToolName>{toolName}</ToolName>
            {isInstalled && !canUpgrade && <UpToDateBadge>已是最新</UpToDateBadge>}
          </NameRow>
          <VersionRow>
            {isInstalled ? (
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
          {isInstalled && onRemove && (
            // info 卸载按钮
            <Button
              type="text"
              size="small"
              danger
              icon={<DeleteOutlined />}
              onClick={onRemove}
              disabled={busy}
            />
          )}
          {isInstalled && (
            // info 启动/停止按钮（未选择模型时禁用并提示）
            <Tooltip title={launchUnavailable && launchDisabledHint ? launchDisabledHint : undefined}>
              <Button
                size="small"
                type={running ? 'default' : 'primary'}
                icon={running ? <StopOutlined /> : <CaretRightOutlined />}
                onClick={running ? onStop : onLaunch}
                loading={running ? stopping : launching}
                disabled={busy || launchUnavailable}
              >
                {running ? '停止' : '启动'}
              </Button>
            </Tooltip>
          )}
          {!isInstalled && (
            // info 安装按钮（未安装时展示，失败后变为重试）
            <Button
              type="primary"
              size="small"
              icon={<DownloadOutlined />}
              onClick={onInstall}
              loading={isInstalling}
              disabled={isUpgrading}
            >
              {installError ? '重试' : '安装'}
            </Button>
          )}
        </Actions>
      </CardHeader>
      {isInstalling && <InstallingRow>正在安装，请稍候…</InstallingRow>}
      {installError && !busy && (
        // info 安装失败提示（点击打开完整错误详情）
        <ErrorRow onClick={onShowError} title="查看完整错误详情">
          安装失败：{installError}
          <ViewDetail>查看详情</ViewDetail>
        </ErrorRow>
      )}
    </CardWrapper>
  );
}
