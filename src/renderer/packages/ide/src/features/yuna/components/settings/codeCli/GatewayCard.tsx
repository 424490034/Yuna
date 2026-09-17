// info gateway 模式版本状态卡（OpenClaw 工具：启停 + 仪表盘，不走安装/版本链路）
import { useMemo } from 'react';
import { Button } from 'antd';
import { CaretRightOutlined, DesktopOutlined, StopOutlined } from '@ant-design/icons';
import { CLI_TOOLS } from './cliTools';
import { useI18n } from '../../../i18n';
import type { GatewayCardProps } from './versionCard.types';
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
} from './versionCard.styles';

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
  // info 组件可见文案
  const { t } = useI18n();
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
            {gatewayBusy
              ? t('settings.codeCli.gateway.startingOrStopping')
              : gatewayRunning
                ? t('settings.codeCli.gateway.running')
                : t('settings.codeCli.gateway.notRunning')}
          </GatewayStatusText>
        </InfoArea>
        <Actions>
          <Button
            size="small"
            icon={<DesktopOutlined />}
            onClick={onOpenDashboard}
            disabled={!gatewayRunning}
          >
            {t('settings.codeCli.gateway.openDashboard')}
          </Button>
          <Button
            size="small"
            type={gatewayRunning ? 'default' : 'primary'}
            icon={gatewayRunning ? <StopOutlined /> : <CaretRightOutlined />}
            onClick={gatewayRunning ? onStop : onLaunch}
            loading={gatewayBusy}
            disabled={gatewayBusy}
          >
            {gatewayRunning
              ? t('settings.codeCli.gateway.stop')
              : t('settings.codeCli.gateway.launch')}
          </Button>
        </Actions>
      </CardHeader>
      <GatewayHint>{t('settings.codeCli.gateway.hint')}</GatewayHint>
    </CardWrapper>
  );
}
