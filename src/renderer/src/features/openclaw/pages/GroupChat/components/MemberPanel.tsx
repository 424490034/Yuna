/**
 * 成员面板组件
 * 右侧抽屉容器，展示房间成员列表、搜索、状态摘要、添加成员等
 * 面板可见时加载成员列表和在线状态
 * 使用公共 Drawer 组件
 * 使用普通 axios 替代 useRequest，避免 useReducer 触发级联重渲染
 */
import React, { useCallback, useEffect, useMemo, useRef } from 'react';
import { Input, Button } from 'antd';
import { PlusOutlined, TeamOutlined, SearchOutlined } from '@ant-design/icons';
import { Drawer } from '../../../../../components/Drawer';
import { useMemberStore } from '../stores/memberStore';
import { NodeIPCServerUrl } from '../../../../../consts/request';
import { request } from '../../../../../utils/request';
import { ONLINE_STATUS_CONFIG } from '../types/member';
import type {
  MemberOnlineStatus,
  MemberApiResponse,
  MemberListResult,
  MemberStatusesResult,
  RoomMember,
} from '../types/member';
import { MemberCard } from './MemberCard';
import { AddMemberDialog } from './AddMemberDialog';
import { RoleChangeDialog } from './RoleChangeDialog';
import {
  SearchBarWrapper,
  StatusSummary,
  StatusItem,
  StatusDot,
  GroupHeader,
  GroupCount,
  MemberListScroll,
  EmptyMemberState,
  DrawerContent,
} from './MemberPanelStyles';

/* 状态分组顺序 */
const STATUS_ORDER: MemberOnlineStatus[] = [
  'registered',
  'busy',
  'away',
  'unregistered',
];

/* 成员面板Props */
interface MemberPanelProps {
  /* 房间ID */
  roomId: string;
  /* 是否可见 */
  visible: boolean;
  /* 关闭回调 */
  onClose: () => void;
}

/* 成员面板组件 */
export const MemberPanel: React.FC<MemberPanelProps> = ({
  roomId,
  visible,
  onClose,
}) => {
  /* Store状态 */
  const members = useMemberStore((s) => s.members);
  const onlineCount = useMemberStore((s) => s.onlineCount);
  const totalCount = useMemberStore((s) => s.totalCount);
  const loading = useMemberStore((s) => s.loading);
  const searchFilter = useMemberStore((s) => s.searchFilter);
  const setSearchFilter = useMemberStore((s) => s.setSearchFilter);
  const showAddMemberDialog = useMemberStore((s) => s.showAddMemberDialog);
  const clearMembers = useMemberStore((s) => s.clearMembers);
  const batchSetMemberListResult = useMemberStore(
    (s) => s.batchSetMemberListResult,
  );
  const batchUpdateMemberStatuses = useMemberStore(
    (s) => s.batchUpdateMemberStatuses,
  );
  const setError = useMemberStore((s) => s.setError);
  const setLoading = useMemberStore((s) => s.setLoading);

  /* 用ref保存store setter，避免useEffect依赖函数引用导致重复触发 */
  const clearMembersRef = useRef(clearMembers);
  clearMembersRef.current = clearMembers;
  const batchSetMemberListResultRef = useRef(batchSetMemberListResult);
  batchSetMemberListResultRef.current = batchSetMemberListResult;
  const batchUpdateMemberStatusesRef = useRef(batchUpdateMemberStatuses);
  batchUpdateMemberStatusesRef.current = batchUpdateMemberStatuses;
  const setErrorRef = useRef(setError);
  setErrorRef.current = setError;
  const setLoadingRef = useRef(setLoading);
  setLoadingRef.current = setLoading;

  /* 组件内计算分组结果，避免 selector 每次返回新对象导致重复订阅重渲染 */
  const groupedMembers = useMemo<
    Record<MemberOnlineStatus, RoomMember[]>
  >(() => {
    const lower = searchFilter.toLowerCase();
    const filteredMembers = searchFilter
      ? members.filter(
          (member) =>
            member.displayName.toLowerCase().includes(lower) ||
            member.roleType.toLowerCase().includes(lower) ||
            member.capabilityTags.some((tag) =>
              tag.toLowerCase().includes(lower),
            ),
        )
      : members;

    return filteredMembers.reduce<Record<MemberOnlineStatus, RoomMember[]>>(
      (groups, member) => {
        const status = member.status.onlineStatus;
        if (groups[status]) {
          groups[status].push(member);
        }
        return groups;
      },
      {
        registered: [],
        unregistered: [],
        busy: [],
        away: [],
      },
    );
  }, [members, searchFilter]);

  /* 加载成员列表（使用普通axios，避免useReducer级联重渲染） */
  useEffect(() => {
    if (!visible) {
      clearMembersRef.current();
      return;
    }
    if (!roomId) return;
    let cancelled = false;
    setLoadingRef.current(true);
    request
      .post<MemberApiResponse<MemberListResult>>(
        NodeIPCServerUrl.OpenClawGroupChatMemberList,
        { roomId },
      )
      .then((res) => {
        if (cancelled) return;
        const result = res.data;
        if (result?.success && result.data) {
          /* 批量设置成员列表结果，单次set减少重渲染 */
          batchSetMemberListResultRef.current({
            members: result.data.members,
            onlineCount: result.data.onlineCount,
            totalCount: result.data.totalCount,
          });
          return request.post<MemberApiResponse<MemberStatusesResult>>(
            NodeIPCServerUrl.OpenClawGroupChatMemberStatuses,
            { roomId },
          );
        }
        setErrorRef.current(result?.error?.message ?? '加载成员列表失败');
        setLoadingRef.current(false);
        return null;
      })
      .then((statusRes) => {
        if (cancelled || !statusRes?.data?.success || !statusRes.data.data) {
          return;
        }
        const result = statusRes.data.data;
        /* 批量更新成员在线状态，单次set减少重渲染 */
        batchUpdateMemberStatusesRef.current(
          result.statuses.map((statusInfo) => ({
            roleId: statusInfo.roleId,
            status: { status: statusInfo },
          })),
          result.onlineCount,
        );
      })
      .catch((err: Error) => {
        if (cancelled) return;
        setErrorRef.current(err.message ?? '加载成员列表失败');
        setLoadingRef.current(false);
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, roomId]);

  /* 搜索变更 */
  const handleSearchChange = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      setSearchFilter(e.target.value);
    },
    [setSearchFilter],
  );

  /* 是否为空 */
  const isEmpty = useMemo(
    () => !loading && members.length === 0,
    [loading, members],
  );

  return (
    <Drawer
      title="成员管理"
      placement="right"
      width={320}
      open={visible}
      onClose={onClose}
    >
      <DrawerContent>
        {/* 搜索栏 */}
        <SearchBarWrapper>
          <Input
            prefix={<SearchOutlined />}
            placeholder="搜索成员..."
            value={searchFilter}
            onChange={handleSearchChange}
            allowClear
          />
        </SearchBarWrapper>

        {/* 状态摘要 */}
        <StatusSummary>
          <StatusItem>
            <StatusDot $status="registered" />
            已注册 {onlineCount}
          </StatusItem>
          <StatusItem>
            <StatusDot $status="unregistered" />
            未注册 {totalCount - onlineCount}
          </StatusItem>
          <StatusItem style={{ marginLeft: 'auto', fontWeight: 500 }}>
            共 {totalCount} 人
          </StatusItem>
        </StatusSummary>

        {/* 成员列表 */}
        {isEmpty ? (
          <EmptyMemberState>
            <TeamOutlined style={{ fontSize: 32, marginBottom: 8 }} />
            暂无成员
          </EmptyMemberState>
        ) : (
          <MemberListScroll>
            {STATUS_ORDER.map((status) => {
              const group = groupedMembers[status] ?? [];
              if (group.length === 0) return null;
              const statusConfig = ONLINE_STATUS_CONFIG[status];
              return (
                <div key={status}>
                  <GroupHeader>
                    <StatusDot $status={status} />
                    {statusConfig.label}
                    <GroupCount>{group.length}</GroupCount>
                  </GroupHeader>
                  {group.map((member, idx) => (
                    <MemberCard
                      key={member.roleId}
                      member={member}
                      roomId={roomId}
                      index={idx}
                    />
                  ))}
                </div>
              );
            })}
          </MemberListScroll>
        )}

        {/* 添加成员按钮 */}
        <Button
          type="primary"
          icon={<PlusOutlined />}
          onClick={showAddMemberDialog}
          style={{ marginTop: 12, width: '100%' }}
        >
          添加成员
        </Button>

        {/* 添加成员对话框 */}
        <AddMemberDialog roomId={roomId} />

        {/* 角色变更对话框 */}
        <RoleChangeDialog roomId={roomId} />
      </DrawerContent>
    </Drawer>
  );
};
