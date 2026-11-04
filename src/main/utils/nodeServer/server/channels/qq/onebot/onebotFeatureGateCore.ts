/**
 * onebotFeatureGateCore — 批次3功能门纯核
 *
 * 负责角色判定、默认值合并与功能开关/角色访问判定；无 IO，可独立单测。
 */

import type {
  OneBotAgentToolRole,
  OneBotConfig,
  OneBotGroupAdminItems,
  OneBotOperationItems,
} from '../onebot.types';

/** 群管子项默认值（全部关闭） */
export const DEFAULT_GROUP_ADMIN_ITEMS: OneBotGroupAdminItems = {
  mute: false,
  unmute: false,
  kick: false,
  clear: false,
  notice: false,
  essence: false,
  card: false,
  title: false,
  setAdmin: false,
  unsetAdmin: false,
};

/** 玩法子项默认值（全部关闭） */
export const DEFAULT_OPERATION_ITEMS: OneBotOperationItems = {
  checkin: false,
  points: false,
  fortune: false,
  dice: false,
  idiom: false,
  poll: false,
  todo: false,
  leaderboard: false,
  reminder: false,
  broadcast: false,
  webhook: false,
  joinApproval: false,
  dailyReport: false,
};

/** 省 token 默认阈值 */
export const DEFAULT_TOKEN_SAVING_THRESHOLD = 40;

/** agent 工具默认最低角色 */
export const DEFAULT_AGENT_TOOLS_ROLE: OneBotAgentToolRole = 'guest';

/** 群管/玩法子项 key */
export type OneBotGroupAdminItem = keyof OneBotGroupAdminItems;
export type OneBotOperationItem = keyof OneBotOperationItems;

/** 功能门 key */
export type OneBotFeatureKey =
  | 'groupAdmin'
  | 'operations'
  | 'tokenSaving'
  | 'agentTools'
  | `groupAdmin.${OneBotGroupAdminItem}`
  | `operations.${OneBotOperationItem}`;

/** 功能门判定结果 */
export interface OneBotFeatureAccess {
  /** 是否允许 */
  allowed: boolean;
  /** 拒绝原因 */
  reason?: string;
}

/** 角色等级（用于 agent 工具最低角色比较） */
const ROLE_RANK: Record<OneBotAgentToolRole, number> = {
  guest: 0,
  member: 1,
  admin: 2,
  owner: 3,
};

/** 判定用户角色（owner 优先） */
export function resolveOneBotRole(
  config: OneBotConfig,
  userId: string,
): 'owner' | 'admin' | 'member' {
  const id = userId.trim();
  if (id && config.ownerIds.some((item) => item.trim() === id)) {
    return 'owner';
  }
  if (id && config.adminIds.some((item) => item.trim() === id)) {
    return 'admin';
  }
  return 'member';
}

/** 合并批次3默认值（缺省全部关闭，兼容存量配置） */
export function mergeOneBotFeatureDefaults(config: OneBotConfig): OneBotConfig {
  return {
    ...config,
    groupAdminEnabled: config.groupAdminEnabled === true,
    groupAdminItems: {
      ...DEFAULT_GROUP_ADMIN_ITEMS,
      ...(config.groupAdminItems ?? {}),
    },
    operationsEnabled: config.operationsEnabled === true,
    operationItems: {
      ...DEFAULT_OPERATION_ITEMS,
      ...(config.operationItems ?? {}),
    },
    tokenSavingEnabled: config.tokenSavingEnabled === true,
    tokenSavingThreshold:
      typeof config.tokenSavingThreshold === 'number'
        ? config.tokenSavingThreshold
        : DEFAULT_TOKEN_SAVING_THRESHOLD,
    agentToolsEnabled: config.agentToolsEnabled === true,
    agentToolsRoleAccess:
      config.agentToolsRoleAccess ?? DEFAULT_AGENT_TOOLS_ROLE,
  };
}

/** 判定功能是否允许当前角色使用 */
export function resolveFeatureAccess(
  config: OneBotConfig,
  role: 'owner' | 'admin' | 'member',
  key: OneBotFeatureKey,
): OneBotFeatureAccess {
  const [group, item] = key.split('.');
  if (group === 'groupAdmin' && item) {
    if (config.groupAdminEnabled !== true) {
      return { allowed: false, reason: '群管功能未开启' };
    }
    if (config.groupAdminItems?.[item as OneBotGroupAdminItem] !== true) {
      return { allowed: false, reason: '该群管子项未开启' };
    }
    if (role !== 'owner' && role !== 'admin') {
      return { allowed: false, reason: '需要管理员或超管权限' };
    }
    return { allowed: true };
  }
  if (group === 'operations' && item) {
    if (config.operationsEnabled !== true) {
      return { allowed: false, reason: '运营玩法未开启' };
    }
    if (config.operationItems?.[item as OneBotOperationItem] !== true) {
      return { allowed: false, reason: '该玩法子项未开启' };
    }
    return { allowed: true };
  }
  if (key === 'groupAdmin') {
    return config.groupAdminEnabled === true
      ? { allowed: true }
      : { allowed: false, reason: '群管功能未开启' };
  }
  if (key === 'operations') {
    return config.operationsEnabled === true
      ? { allowed: true }
      : { allowed: false, reason: '运营玩法未开启' };
  }
  if (key === 'tokenSaving') {
    return config.tokenSavingEnabled === true
      ? { allowed: true }
      : { allowed: false, reason: '省 token 未开启' };
  }
  if (config.agentToolsEnabled !== true) {
    return { allowed: false, reason: 'agent 工具集未开启' };
  }
  const minimum = config.agentToolsRoleAccess ?? DEFAULT_AGENT_TOOLS_ROLE;
  return ROLE_RANK[role] >= ROLE_RANK[minimum]
    ? { allowed: true }
    : { allowed: false, reason: '当前角色无工具访问权限' };
}
