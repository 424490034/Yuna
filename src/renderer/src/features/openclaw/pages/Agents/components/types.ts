/**
 * Agent 设置抽屉相关类型定义
 */
import type { ChannelType } from '../../../types/channel';

/* Tab 键类型 */
export type SettingTabKey =
  | 'basic'
  | 'identity'
  | 'subagents'
  | 'groupChat'
  | 'skills'
  | 'tools'
  | 'advanced';

/* 已分配渠道信息 */
export interface AssignedChannel {
  channelType: string;
  accountId: string;
  name: string;
  error?: string;
}

/* 渠道组项 */
export interface ChannelGroupItem {
  channelType: string;
  defaultAccountId: string;
  status: 'connected' | 'connecting' | 'disconnected' | 'error' | 'degraded';
  accounts: {
    accountId: string;
    name: string;
    agentId?: string;
    lastError?: string;
  }[];
}

/* Agent 设置抽屉属性 */
export interface AgentSettingsDrawerProps {
  open: boolean;
  agent: {
    id: string;
    name: string;
    isDefault: boolean;
    modelDisplay: string;
    inheritedModel?: boolean;
    modelRef?: string | null;
    channelTypes: ChannelType[];
  } | null;
  channelGroups: ChannelGroupItem[];
  allAgents: {
    id: string;
    name: string;
  }[];
  onClose: () => void;
}
