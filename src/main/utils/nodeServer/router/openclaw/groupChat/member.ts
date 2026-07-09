import { NodeIPCServerUrl } from '../../../consts/router';
import type { LogicFuncProps } from '../../index';
import { MemberModel } from '../../../store/groupChat/memberModel';
import type { GroupMemberSql } from '../../../store/groupChat/memberModel';

/* 有效角色类型列表 */
const VALID_ROLE_TYPES = ['architect', 'product_manager', 'developer', 'designer', 'tester', 'user'];

/* 将SQL行转换为前端RoomMember格式 */
function sqlToMember(row: GroupMemberSql) {
  return {
    id: row.roleId,
    roleId: row.roleId,
    displayName: row.displayName,
    avatar: row.avatar ?? '',
    roleType: row.roleType,
    agentId: row.agentId,
    isUser: row.isUser,
    joinedAt: row.joinedAt,
    status: {
      roleId: row.roleId,
      onlineStatus: row.onlineStatus,
      lastStatusChangeAt: row.lastStatusChangeAt ?? Date.now(),
      lastActiveAt: row.lastActiveAt ?? Date.now(),
      statusMessage: row.statusMessage,
      changeReason: row.changeReason ?? 'manual',
    },
    capabilityTags: row.capabilityTags ? JSON.parse(row.capabilityTags) : [],
    responsibility: row.responsibility ?? '',
    colorCode: row.colorCode ?? '#6B7280',
    isAdmin: row.isAdmin,
    isMuted: row.isMuted,
  };
}

/* 群聊成员路由处理 */
export const groupChatMemberRoutes = {
  /* 获取房间成员列表 */
  [NodeIPCServerUrl.OpenClawGroupChatMemberList]: async ({ requestBody }: LogicFuncProps<{ roomId: string }, unknown>) => {
    const data = requestBody.body;
    /* 校验roomId必填 */
    if (!data.roomId) {
      return { success: false, data: null, error: { code: 'VALIDATION_FAILED', message: '参数校验失败' } };
    }
    /* 查询成员列表 */
    const result = await MemberModel.queryMembers(data.roomId);
    /* 转换为前端格式 */
    const members = result.list.map(sqlToMember);
    /* 统计已注册成员数 */
    const onlineCount = members.filter((m) => m.status.onlineStatus === 'registered').length;
    return { success: true, data: { members, onlineCount, totalCount: members.length }, error: null };
  },

  /* 添加成员到房间 */
  [NodeIPCServerUrl.OpenClawGroupChatMemberAdd]: async ({ requestBody }: LogicFuncProps<{
    roomId: string;
    roleId: string;
    agentId?: string | null;
  }, unknown>) => {
    const data = requestBody.body;
    /* 校验必填参数 */
    if (!data.roomId) {
      return { success: false, data: null, error: { code: 'VALIDATION_FAILED', message: '参数校验失败' } };
    }
    if (!data.roleId) {
      return { success: false, data: null, error: { code: 'VALIDATION_FAILED', message: '参数校验失败' } };
    }
    /* 检查成员是否已存在 */
    const existing = await MemberModel.queryMemberByIds(data.roomId, data.roleId);
    if (existing) {
      return { success: false, data: null, error: { code: 'MEMBER_ALREADY_EXISTS', message: 'MEMBER_ALREADY_EXISTS' } };
    }
    /* 生成默认成员信息 */
    const now = Date.now();
    const roleType = data.roleId.split('_')[0] || 'user';
    const displayName = data.roleId.replace(/_/g, ' ');
    /* 添加成员到数据库 */
    await MemberModel.addMember({
      roomId: data.roomId,
      roleId: data.roleId,
      displayName,
      avatar: null,
      roleType: VALID_ROLE_TYPES.includes(roleType) ? roleType : 'user',
      agentId: data.agentId ?? null,
      isUser: false,
      joinedAt: now,
      onlineStatus: 'unregistered',
      lastStatusChangeAt: now,
      lastActiveAt: now,
      statusMessage: null,
      changeReason: 'manual',
      capabilityTags: null,
      responsibility: null,
      colorCode: null,
      isAdmin: false,
      isMuted: false,
    });
    /* 查询并返回新成员数据 */
    const newMember = await MemberModel.queryMemberByIds(data.roomId, data.roleId);
    return { success: true, data: { success: true, errorMessage: null, updatedMember: newMember ? sqlToMember(newMember) : null }, error: null };
  },

  /* 从房间移除成员 */
  [NodeIPCServerUrl.OpenClawGroupChatMemberRemove]: async ({ requestBody }: LogicFuncProps<{ roomId: string; roleId: string }, unknown>) => {
    const data = requestBody.body;
    /* 校验必填参数 */
    if (!data.roomId || !data.roleId) {
      return { success: false, data: null, error: { code: 'VALIDATION_FAILED', message: '参数校验失败' } };
    }
    /* 检查成员是否存在 */
    const existing = await MemberModel.queryMemberByIds(data.roomId, data.roleId);
    if (!existing) {
      return { success: false, data: null, error: { code: 'MEMBER_NOT_FOUND', message: '成员不存在' } };
    }
    /* 删除成员 */
    const result = await MemberModel.deleteMember(data.roomId, data.roleId);
    if (!result) {
      return { success: false, data: null, error: { code: 'DELETE_FAILED', message: '删除失败' } };
    }
    return { success: true, data: { success: true, errorMessage: null, updatedMember: null }, error: null };
  },

  /* 变更成员角色类型 */
  [NodeIPCServerUrl.OpenClawGroupChatMemberChangeRole]: async ({ requestBody }: LogicFuncProps<{
    roomId: string;
    roleId: string;
    newRoleType: string;
  }, unknown>) => {
    const data = requestBody.body;
    /* 校验必填参数 */
    if (!data.roomId || !data.roleId) {
      return { success: false, data: null, error: { code: 'VALIDATION_FAILED', message: '参数校验失败' } };
    }
    /* 校验角色类型有效性 */
    if (!VALID_ROLE_TYPES.includes(data.newRoleType)) {
      return { success: false, data: null, error: { code: 'MEMBER_INVALID_ROLE_TYPE', message: 'MEMBER_INVALID_ROLE_TYPE' } };
    }
    /* 检查成员是否存在 */
    const existing = await MemberModel.queryMemberByIds(data.roomId, data.roleId);
    if (!existing) {
      return { success: false, data: null, error: { code: 'MEMBER_NOT_FOUND', message: '成员不存在' } };
    }
    /* 更新角色类型 */
    await MemberModel.updateMember(data.roomId, data.roleId, { roleType: data.newRoleType });
    /* 查询并返回更新后的成员 */
    const updated = await MemberModel.queryMemberByIds(data.roomId, data.roleId);
    return { success: true, data: { success: true, errorMessage: null, updatedMember: updated ? sqlToMember(updated) : null }, error: null };
  },

  /* 设置成员管理员权限 */
  [NodeIPCServerUrl.OpenClawGroupChatMemberSetAdmin]: async ({ requestBody }: LogicFuncProps<{
    roomId: string;
    roleId: string;
    isAdmin: boolean;
  }, unknown>) => {
    const data = requestBody.body;
    /* 校验必填参数 */
    if (!data.roomId || !data.roleId) {
      return { success: false, data: null, error: { code: 'VALIDATION_FAILED', message: '参数校验失败' } };
    }
    /* 检查成员是否存在 */
    const existing = await MemberModel.queryMemberByIds(data.roomId, data.roleId);
    if (!existing) {
      return { success: false, data: null, error: { code: 'MEMBER_NOT_FOUND', message: '成员不存在' } };
    }
    /* 更新管理员权限 */
    await MemberModel.updateMember(data.roomId, data.roleId, { isAdmin: data.isAdmin });
    /* 查询并返回更新后的成员 */
    const updated = await MemberModel.queryMemberByIds(data.roomId, data.roleId);
    return { success: true, data: { success: true, errorMessage: null, updatedMember: updated ? sqlToMember(updated) : null }, error: null };
  },

  /* 更新成员配置 */
  [NodeIPCServerUrl.OpenClawGroupChatMemberUpdateConfig]: async ({ requestBody }: LogicFuncProps<{
    roomId: string;
    roleId: string;
    config: { capabilityTags?: string[]; responsibility?: string };
  }, unknown>) => {
    const data = requestBody.body;
    /* 校验必填参数 */
    if (!data.roomId || !data.roleId) {
      return { success: false, data: null, error: { code: 'VALIDATION_FAILED', message: '参数校验失败' } };
    }
    /* 检查成员是否存在 */
    const existing = await MemberModel.queryMemberByIds(data.roomId, data.roleId);
    if (!existing) {
      return { success: false, data: null, error: { code: 'MEMBER_NOT_FOUND', message: '成员不存在' } };
    }
    /* 构建更新数据 */
    const updateData: Record<string, unknown> = {};
    if (data.config.capabilityTags) {
      updateData.capabilityTags = JSON.stringify(data.config.capabilityTags);
    }
    if (data.config.responsibility !== undefined) {
      updateData.responsibility = data.config.responsibility;
    }
    /* 更新成员配置 */
    await MemberModel.updateMember(data.roomId, data.roleId, updateData as Partial<Omit<GroupMemberSql, 'id' | 'roomId' | 'roleId'>>);
    /* 查询并返回更新后的成员 */
    const updated = await MemberModel.queryMemberByIds(data.roomId, data.roleId);
    return { success: true, data: { success: true, errorMessage: null, updatedMember: updated ? sqlToMember(updated) : null }, error: null };
  },

  /* 获取成员状态列表 */
  [NodeIPCServerUrl.OpenClawGroupChatMemberStatuses]: async ({ requestBody }: LogicFuncProps<{ roomId: string }, unknown>) => {
    const data = requestBody.body;
    /* 校验roomId必填 */
    if (!data.roomId) {
      return { success: false, data: null, error: { code: 'VALIDATION_FAILED', message: '参数校验失败' } };
    }
    /* 查询成员列表 */
    const result = await MemberModel.queryMembers(data.roomId);
    /* 提取状态信息 */
    const statuses = result.list.map((row) => ({
      roleId: row.roleId,
      onlineStatus: row.onlineStatus,
      lastStatusChangeAt: row.lastStatusChangeAt ?? Date.now(),
      lastActiveAt: row.lastActiveAt ?? Date.now(),
      statusMessage: row.statusMessage,
      changeReason: row.changeReason ?? 'manual',
    }));
    /* 统计已注册成员数 */
    const onlineCount = statuses.filter((s) => s.onlineStatus === 'registered').length;
    return { success: true, data: { statuses, onlineCount }, error: null };
  },

  /* 禁言/解除禁言成员 */
  [NodeIPCServerUrl.OpenClawGroupChatMemberMute]: async ({ requestBody }: LogicFuncProps<{
    roomId: string;
    roleId: string;
    isMuted: boolean;
  }, unknown>) => {
    const data = requestBody.body;
    /* 校验必填参数 */
    if (!data.roomId || !data.roleId) {
      return { success: false, data: null, error: { code: 'VALIDATION_FAILED', message: '参数校验失败' } };
    }
    /* 检查成员是否存在 */
    const existing = await MemberModel.queryMemberByIds(data.roomId, data.roleId);
    if (!existing) {
      return { success: false, data: null, error: { code: 'MEMBER_NOT_FOUND', message: '成员不存在' } };
    }
    /* 更新禁言状态 */
    await MemberModel.updateMember(data.roomId, data.roleId, { isMuted: data.isMuted });
    /* 查询并返回更新后的成员 */
    const updated = await MemberModel.queryMemberByIds(data.roomId, data.roleId);
    return { success: true, data: { success: true, updatedMember: updated ? sqlToMember(updated) : null, errorMessage: null }, error: null };
  },
};
