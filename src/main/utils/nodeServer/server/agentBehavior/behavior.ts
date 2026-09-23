import { LogicFuncProps } from '../../router';

/** 请求体形状（七字段全可选；空请求 = 查询当前档位） */
export type AgentBehaviorRequest = {
  personality?: unknown;
  delegationBias?: unknown;
  customIdentity?: unknown;
  customPersona?: unknown;
  agentName?: unknown;
  userNickname?: unknown;
  personalityNote?: unknown;
};

type AgentBehaviorProps = LogicFuncProps<unknown, AgentBehaviorRequest>;

/**
 * agent 行为档位公共接口（GET/POST /public-api/public/agent/behavior）
 * 空请求返回当前档位；携带字段时按部分补丁合并写入（仅显式字段覆盖，非法值归一回落）
 */
export default async (requestData?: AgentBehaviorProps) => {
  const { readAgentBehaviorState, writeAgentBehaviorState } = await import(
    '../ideAsync/agentBehaviorSettingsCore'
  );
  const body = (requestData?.requestBody?.body ?? {}) as AgentBehaviorRequest;
  // info 空请求 = 只读查询；带任一字段 = 部分补丁写入
  const hasPatch =
    body.personality !== undefined ||
    body.delegationBias !== undefined ||
    body.customIdentity !== undefined ||
    body.customPersona !== undefined ||
    body.agentName !== undefined ||
    body.userNickname !== undefined ||
    body.personalityNote !== undefined;
  if (!hasPatch) {
    return { ok: true, behavior: await readAgentBehaviorState() };
  }
  return writeAgentBehaviorState(body);
};
