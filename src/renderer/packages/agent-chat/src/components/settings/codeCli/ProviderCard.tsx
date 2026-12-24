// info 编码 CLI provider 配置卡片（ConfigList 行组件）
// info 供应商配置卡片（启用/配置/置顶，支持拖拽把手）
import styled from 'styled-components';
import { Avatar, Button, Tooltip } from 'antd';
import {
  ArrowUpOutlined,
  CaretRightOutlined,
  EditOutlined,
  HolderOutlined,
  StopOutlined,
} from '@ant-design/icons';
import { FontSize } from '../../../vendor/renderer/packages/ide/src/styles/FontSize';
import { getProviderIconUrl } from '../../../utils/providerIcons';
import type { ProviderAccount } from '../../../types/codeCli';
import { useI18n } from '../../../i18n';
import { getYunaRootPopupContainer } from '../../../utils/yunaPopupContainer';
import { codeCliTheme } from './codeCliTheme';
import type { DragHandleProps } from './ReorderableList';

// info provider 卡片接口
export interface ProviderCardProps {
  // info 供应商账户
  provider: ProviderAccount;
  // info 供应商展示名称
  providerName: string;
  // info 当前选中的模型名称
  modelName?: string;
  // info 是否为当前启用供应商
  isCurrent: boolean;
  // info 是否为 own-login 虚拟条目（无模型/无参数配置）
  ownLogin?: boolean;
  // info own-login 登录状态（null 未探测/不适用，渲染行内 Tag）
  loginStatus?: boolean | null;
  // info own-login 去登录回调（拉起终端执行 /login 登录流）
  onLogin?: () => void;
  // info 副标题描述（网关等虚拟条目）
  description?: string;
  // info 是否处于拖拽中（半透明反馈）
  dragging?: boolean;
  // info 拖拽把手属性（绑定到把手元素）
  dragHandleProps?: DragHandleProps;
  // info 移到顶部回调
  onMoveToTop?: () => void;
  // info 配置回调
  onConfigure?: () => void;
  // info 启用/停用回调
  onToggleCurrent: () => void;
  // info 启用/停用操作中（写配置文件期间禁用按钮）
  toggleLoading?: boolean;
}

// info 卡片容器（当前项主色边框高亮；拖拽中半透明反馈）
const CardWrapper = styled.div<{ $isCurrent?: boolean; $dragging?: boolean }>`
  display: flex;
  align-items: center;
  gap: 14px;
  padding: 16px 18px;
  border: 1px solid ${({ $isCurrent }) => ($isCurrent ? codeCliTheme.accent : codeCliTheme.borderDefault)};
  border-radius: ${codeCliTheme.radiusCard};
  background: ${({ $isCurrent }) => ($isCurrent ? codeCliTheme.tintSoft : codeCliTheme.bgSurface)};
  opacity: ${({ $dragging }) => ($dragging ? 0.5 : 1)};
  transition:
    border-color 0.2s,
    opacity 0.2s;

  &:hover {
    border-color: ${({ $isCurrent }) =>
      $isCurrent
        ? codeCliTheme.accent
        : `color-mix(in srgb, ${codeCliTheme.textPrimary} 16%, transparent)`};
  }
`;

// info 拖拽把手（仅把手区域可触发拖拽，鼠标样式 grab）
const DragHandle = styled.span`
  flex-shrink: 0;
  display: inline-flex;
  align-items: center;
  color: ${codeCliTheme.textSecondary};
  cursor: grab;

  &:active {
    cursor: grabbing;
  }

  &:hover {
    color: ${codeCliTheme.textPrimary};
  }
`;

// info 供应商图标
const ProviderAvatar = styled(Avatar)`
  flex-shrink: 0;
  background: ${codeCliTheme.bgSurface};
`;

// info 名称与模型文本区
const InfoArea = styled.div`
  flex: 1;
  min-width: 0;
`;

// info 供应商名称
const ProviderName = styled.span`
  font-size: ${FontSize.Medium};
  color: ${codeCliTheme.textPrimary};
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
`;

// info 模型名称
const ModelName = styled.span`
  margin-left: 8px;
  font-size: ${FontSize.XSmall};
  font-family: monospace;
  color: ${codeCliTheme.textSecondary};
`;

// info own-login 登录状态徽标（已登录绿 / 未登录灰）
const LoginTag = styled.span<{ $loggedIn?: boolean }>`
  margin-left: 8px;
  padding: 0 6px;
  border-radius: 4px;
  font-size: ${FontSize.XSmall};
  color: ${({ $loggedIn }) => ($loggedIn ? codeCliTheme.success : codeCliTheme.textSecondary)};
  background: ${({ $loggedIn }) => ($loggedIn ? codeCliTheme.successSoft : codeCliTheme.bgSurface)};
  border: 1px solid
    ${({ $loggedIn }) => ($loggedIn ? codeCliTheme.success : codeCliTheme.borderDefault)};
`;

// info 副标题描述（网关等虚拟条目的补充说明）
const Description = styled.div`
  margin-top: 2px;
  font-size: ${FontSize.XSmall};
  color: ${codeCliTheme.textSecondary};
`;

// info 操作按钮区（hover 卡片时显示）
const Actions = styled.div`
  display: flex;
  align-items: center;
  gap: 4px;
  flex-shrink: 0;
  opacity: 0;
  transition: opacity 0.2s;

  ${CardWrapper}:hover &,
  ${CardWrapper}:focus-within & {
    opacity: 1;
  }
`;

/** 编码 CLI provider 配置卡片 */
export function ProviderCard({
  provider,
  providerName,
  modelName,
  isCurrent,
  ownLogin = false,
  loginStatus,
  onLogin,
  description,
  dragging = false,
  dragHandleProps,
  onMoveToTop,
  onConfigure,
  onToggleCurrent,
  toggleLoading = false,
}: ProviderCardProps) {
  // info 组件可见文案
  const { t } = useI18n();

  // info 供应商图标 URL（按 vendor 维度获取）
  const iconUrl = getProviderIconUrl(provider.vendorId);

  return (
    <CardWrapper $isCurrent={isCurrent} $dragging={dragging}>
      {/* info 拖拽把手（仅把手区域可触发拖拽） */}
      {dragHandleProps && (
        <DragHandle
          ref={dragHandleProps.setActivatorNodeRef}
          {...dragHandleProps.attributes}
          {...dragHandleProps.listeners}
        >
          <HolderOutlined />
        </DragHandle>
      )}
      <ProviderAvatar size={24} shape="square" src={iconUrl} alt={providerName}>
        {providerName.charAt(0)}
      </ProviderAvatar>
      <InfoArea>
        <ProviderName>{providerName}</ProviderName>
        {modelName && <ModelName>{modelName}</ModelName>}
        {ownLogin && loginStatus !== undefined && loginStatus !== null && (
          // info own-login 登录状态徽标（已登录绿/未登录灰）
          <LoginTag $loggedIn={loginStatus}>
            {loginStatus
              ? t('settings.codeCli.provider.loggedIn')
              : t('settings.codeCli.provider.notLoggedIn')}
          </LoginTag>
        )}
        {description && <Description>{description}</Description>}
      </InfoArea>
      <Actions>
        {onMoveToTop && (
          // info 移到顶部按钮
          <Tooltip title={t('settings.codeCli.provider.moveToTop')} getPopupContainer={getYunaRootPopupContainer}>
            <Button type="text" size="small" icon={<ArrowUpOutlined />} onClick={onMoveToTop} />
          </Tooltip>
        )}
        {/* info 配置按钮（own-login 无参数配置，不展示） */}
        {!ownLogin && onConfigure && (
          <Tooltip title={t('settings.codeCli.provider.configure')} getPopupContainer={getYunaRootPopupContainer}>
            <Button type="text" size="small" icon={<EditOutlined />} onClick={onConfigure} />
          </Tooltip>
        )}
        {/* info own-login 去登录按钮（拉起终端跑 CLI 登录流；未登录时突出显示） */}
        {ownLogin && onLogin && (
          <Button type="text" size="small" onClick={onLogin}>
            {t('settings.codeCli.provider.login')}
          </Button>
        )}
        {/* info 启用/停用按钮（当前项停用，非当前项启用） */}
        <Button
          size="small"
          danger={isCurrent}
          icon={isCurrent ? <StopOutlined /> : <CaretRightOutlined />}
          onClick={onToggleCurrent}
          loading={toggleLoading}
        >
          {isCurrent
            ? t('settings.codeCli.provider.disable')
            : t('settings.codeCli.provider.enable')}
        </Button>
      </Actions>
    </CardWrapper>
  );
}
