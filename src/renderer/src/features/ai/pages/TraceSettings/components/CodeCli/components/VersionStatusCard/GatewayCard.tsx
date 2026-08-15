// info gateway 模式版本状态卡（OpenClaw 工具：启停 + 仪表盘，不走安装/版本链路）
import { useMemo } from 'react';
import { Button } from 'antd';
import { CaretRightOutlined, DesktopOutlined, StopOutlined } from '@ant-design/icons';
import { CodeCli } from '../../../../../../../../../../shared/types/codeCli';
import { CLI_TOOLS } from '../../constants/cliTools';
import {
  Actions,
  CardHeader,
  CardWrapper,
  GatewayHint,
  GatewayStatusText,
  InfoArea,
  NameRow,
  ToolIcon,
  ToolName,
} from './styles';

// info gateway 版本状态卡接口
export interface GatewayCardProps {
  // info 工具 ID
  toolId: CodeCli;
  // info 工具名称
  toolName: string;
  // info 启动回调
  onLaunch?: () => void;
  // info 停止回调
  onStop?: () => void;
  // info gateway 运行中
  gatewayRunning?: boolean;
  // info gateway 忙碌（启动/停止中）
  gatewayBusy?: boolean;
  // info 打开仪表盘回调
  onOpenDashboard?: () => void;
}

/** gateway 模式版本状态卡组件 */
export function GatewayCard({
  toolId,
  toolName,
  onLaunch,
  onStop,
  gatewayRunning = false,
  gatewayBusy = false,
  onOpenDashboard,
}: GatewayCardProps) {
  // info 工具图标组件（按工具 ID 从常量表查找）
  const toolIcon = useMemo(() => CLI_TOOLS.find((tool) => tool.value === toolId)?.icon, [toolId]);
  // info 图标组件大写命名，满足 JSX 组件渲染要求
  const IconComponent = toolIcon;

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
