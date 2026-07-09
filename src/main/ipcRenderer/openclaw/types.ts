/**
 * OpenClaw IPC 类型定义
 */

/* Gateway 启动参数 */
export interface OpenClawGatewayStartPayload {
  port?: number;
}

/* Agent 创建参数 */
export interface OpenClawAgentCreatePayload {
  name: string;
  model?: string;
  systemPrompt?: string;
  channels?: string[];
}

/* Agent 编辑参数 */
export interface OpenClawAgentEditPayload {
  agentId: string;
  name?: string;
  model?: string;
  systemPrompt?: string;
}

/* Channel 创建参数 */
export interface OpenClawChannelCreatePayload {
  type: string;
  config: Record<string, unknown>;
}

/* Channel 编辑参数 */
export interface OpenClawChannelEditPayload {
  channelId: string;
  config: Record<string, unknown>;
}

/* Provider 新增/编辑参数 */
export interface OpenClawProviderUpsertPayload {
  id?: string;
  name: string;
  type: string;
  apiKey?: string;
  baseUrl?: string;
  model?: string;
  enabled?: boolean;
}

/* Skill 安装参数 */
export interface OpenClawSkillInstallPayload {
  skillId: string;
  source?: string;
  version?: string;
}

/* Skill 更新参数 */
export interface OpenClawSkillUpdatePayload {
  skillId: string;
  enabled?: boolean;
  config?: Record<string, unknown>;
}

/* Session 列表查询参数 */
export interface OpenClawSessionsListPayload {
  agentId?: string;
  limit?: number;
  offset?: number;
}

/* Session 历史查询参数 */
export interface OpenClawSessionsHistoryPayload {
  sessionId: string;
  limit?: number;
  before?: string;
  after?: string;
}

/* Settings 获取参数 */
export interface OpenClawSettingsGetPayload {
  key?: string;
}

/* Settings 设置参数 */
export interface OpenClawSettingsSetPayload {
  key: string;
  value: unknown;
}

/* Channel ID 参数 */
export interface OpenClawChannelIdPayload {
  channelId: string;
}

/* Skill ID 参数 */
export interface OpenClawSkillIdPayload {
  skillId: string;
}

/* Agent ID 参数 */
export interface OpenClawAgentIdPayload {
  agentId: string;
}
