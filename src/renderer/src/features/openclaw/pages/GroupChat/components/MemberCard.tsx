/**
 * 成员卡片组件
 * 展示单个成员信息：头像、名称、Agent绑定、角色徽章、状态、禁言开关
 * 支持展开详情区域
 */
import React, { useCallback, useMemo } from 'react';
import type { RoomMember } from '../types/member';
import { ROLE_TYPE_CONFIG, ONLINE_STATUS_CONFIG } from '../types/member';
import { useMemberStore } from '../stores/memberStore';
import { confirm } from '../../../../../components/confirm';
import { NodeIPCServerUrl } from '../../../../../consts/request';
import { request } from '../../../../../utils/request';
import type { MemberApiResponse, MemberActionResult } from '../types/member';
import {
  MemberCardWrapper,
  MemberCardRow,
  AvatarContainer,
  AvatarEmoji,
  AvatarStatusDot,
  MemberInfoArea,
  MemberName,
  AgentName,
  RoleBadge,
  AdminBadge,
  MuteSwitch,
  MuteSwitchKnob,
  MemberDetailWrapper,
  DetailLabel,
  DetailContent,
  DetailActions,
  DetailActionLink,
} from './MemberPanelStyles';

/* 成员卡片Props */
interface MemberCardProps {
  /* 成员数据 */
  member: RoomMember;
  /* 房间ID */
  roomId: string;
  /* 卡片索引（用于交错动画） */
  index: number;
}

/* 成员卡片组件 */
export const MemberCard: React.FC<MemberCardProps> = ({ member, roomId, index }) => {
  /* Store状态 */
  const expandedMemberId = useMemberStore((s) => s.expandedMemberId);
  const setExpandedMemberId = useMemberStore((s) => s.setExpandedMemberId);
  const updateMemberInList = useMemberStore((s) => s.updateMemberInList);
  const removeMember = useMemberStore((s) => s.removeMember);
  const showRoleChangeDialog = useMemberStore((s) => s.showRoleChangeDialog);

  /* 是否展开 */
  const isExpanded = useMemo(
    () => expandedMemberId === member.roleId,
    [expandedMemberId, member.roleId],
  );

  /* 角色配置 */
  const roleConfig = useMemo(
    () => ROLE_TYPE_CONFIG[member.roleType] ?? ROLE_TYPE_CONFIG.user,
    [member.roleType],
  );

  /* 状态配置 */
  const statusConfig = useMemo(
    () => ONLINE_STATUS_CONFIG[member.status.onlineStatus] ?? ONLINE_STATUS_CONFIG.unregistered,
    [member.status.onlineStatus],
  );

  /* 切换展开/收起 */
  const handleToggleExpand = useCallback(() => {
    setExpandedMemberId(isExpanded ? null : member.roleId);
  }, [isExpanded, member.roleId, setExpandedMemberId]);

  /* 切换禁言 */
  const handleToggleMute = useCallback(async (e: React.MouseEvent) => {
    e.stopPropagation();
    const nextMuted = !member.isMuted;
    await request.post<MemberApiResponse<MemberActionResult>>(
      NodeIPCServerUrl.OpenClawGroupChatMemberMute,
      {
        roomId,
        roleId: member.roleId,
        isMuted: nextMuted,
      },
    );
    /* 更新本地状态 */
    updateMemberInList(member.roleId, { isMuted: nextMuted });
  }, [member.isMuted, member.roleId, roomId, updateMemberInList]);

  /* 移除成员 */
  const handleRemove = useCallback(async (e: React.MouseEvent) => {
    e.stopPropagation();
    confirm({
      title: `移除成员"${member.displayName}"`,
      content: '移除后该角色将不再参与协作，确认移除？',
      okType: 'danger',
      okText: '确认移除',
      cancelText: '取消',
      onOk: async () => {
        await request.post<MemberApiResponse<MemberActionResult>>(
          NodeIPCServerUrl.OpenClawGroupChatMemberRemove,
          {
            roomId,
            roleId: member.roleId,
          },
        );
        removeMember(member.roleId);
      },
    });
  }, [member.displayName, member.roleId, roomId, removeMember]);

  /* 变更角色 */
  const handleChangeRole = useCallback((e: React.MouseEvent) => {
    e.stopPropagation();
    showRoleChangeDialog(member.roleId);
  }, [member.roleId, showRoleChangeDialog]);

  return (
    <>
      <MemberCardWrapper
        $isExpanded={isExpanded}
        $isMuted={member.isMuted}
        $index={index}
        onClick={handleToggleExpand}
      >
        <MemberCardRow>
          {/* 头像 */}
          <AvatarContainer>
            <AvatarEmoji $colorCode={member.colorCode || roleConfig.color}>
              {member.avatar || roleConfig.icon}
            </AvatarEmoji>
            <AvatarStatusDot $status={member.status.onlineStatus} />
          </AvatarContainer>

          {/* 信息区 */}
          <MemberInfoArea>
            <MemberName $isMuted={member.isMuted}>{member.displayName}</MemberName>
            <AgentName>
              {member.isUser ? '你' : member.agentId ? `Agent: ${member.agentId}` : 'Agent: 未绑定'}
            </AgentName>
          </MemberInfoArea>

          {/* 角色徽章 */}
          <RoleBadge
            $bgColor={`${roleConfig.color}15`}
            $fgColor={roleConfig.color}
          >
            {roleConfig.icon} {roleConfig.label}
          </RoleBadge>

          {/* 管理员标识 */}
          {member.isAdmin && <AdminBadge>👑 管理员</AdminBadge>}

          {/* 禁言开关（非用户成员才显示） */}
          {!member.isUser && (
            <MuteSwitch $isMuted={member.isMuted} onClick={handleToggleMute}>
              <MuteSwitchKnob $isMuted={member.isMuted} />
            </MuteSwitch>
          )}
        </MemberCardRow>
      </MemberCardWrapper>

      {/* 详情展开区域 */}
      <MemberDetailWrapper $isExpanded={isExpanded}>
        {/* 职责描述 */}
        {member.responsibility && (
          <>
            <DetailLabel>职责</DetailLabel>
            <DetailContent>{member.responsibility}</DetailContent>
          </>
        )}

        {/* 能力标签 */}
        {member.capabilityTags.length > 0 && (
          <>
            <DetailLabel>能力标签</DetailLabel>
            <DetailContent>{member.capabilityTags.join('、')}</DetailContent>
          </>
        )}

        {/* 状态信息 */}
        <DetailLabel>状态</DetailLabel>
        <DetailContent>
          {statusConfig.label}
          {member.status.statusMessage && ` - ${member.status.statusMessage}`}
        </DetailContent>

        {/* 操作按钮 */}
        <DetailActions>
          {!member.isUser && (
            <>
              <DetailActionLink onClick={handleChangeRole}>变更角色</DetailActionLink>
              <DetailActionLink $danger onClick={handleRemove}>移除成员</DetailActionLink>
            </>
          )}
        </DetailActions>
      </MemberDetailWrapper>
    </>
  );
};
