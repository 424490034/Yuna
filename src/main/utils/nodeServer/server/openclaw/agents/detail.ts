/**
 * Agent 详情接口
 * 获取单个 Agent 的完整配置信息
 */
import { listAgentsSnapshot } from '../../../../openclaw/utils/agent-config';
import { readOpenClawConfig } from '../../../../openclaw/utils/channel-config';
import type { LogicFuncProps } from '../../../router';

/* 身份配置 */
interface IdentityConfig {
  name?: string;
  theme?: string;
  emoji?: string;
  avatar?: string;
}

/* 子智能体配置 */
interface SubagentConfig {
  allowAgents?: string[];
  model?: string;
  requireAgentId?: boolean;
  maxConcurrent?: number;
  maxSpawnDepth?: number;
  maxChildrenPerAgent?: number;
  runTimeoutSeconds?: number;
  thinking?: string;
}

/* 群聊配置 */
interface GroupChatConfig {
  mentionPatterns?: string[];
  historyLimit?: number;
}

/* 心跳配置 */
interface HeartbeatConfig {
  enabled?: boolean;
  intervalSeconds?: number;
  timeoutSeconds?: number;
}

/* 记忆搜索配置 */
interface MemorySearchConfig {
  enabled?: boolean;
  topK?: number;
  threshold?: number;
}

/* 人类延迟配置 */
interface HumanDelayConfig {
  enabled?: boolean;
  minMs?: number;
  maxMs?: number;
}

/* 运行时配置 */
interface RuntimeConfig {
  type: 'embedded' | 'acp';
  acp?: {
    agent?: string;
    backend?: string;
    mode?: 'persistent' | 'oneshot';
    cwd?: string;
  };
}

/* 沙箱配置 */
interface SandboxConfig {
  enabled?: boolean;
  fsPolicy?: 'none' | 'ro' | 'rw';
}

/* 工具配置 */
interface ToolsConfig {
  allow?: string[];
  deny?: string[];
}

/* Agent 详情 */
interface AgentDetail {
  id: string;
  name: string;
  isDefault: boolean;
  modelDisplay: string;
  modelRef: string | null;
  overrideModelRef: string | null;
  inheritedModel: boolean;
  workspace: string;
  agentDir: string;
  mainSessionKey: string;
  channelTypes: string[];
  identity?: IdentityConfig;
  subagents?: SubagentConfig;
  groupChat?: GroupChatConfig;
  skills?: string[];
  thinkingDefault?: string;
  reasoningDefault?: string;
  fastModeDefault?: boolean;
  verboseDefault?: string;
  tools?: ToolsConfig;
  heartbeat?: HeartbeatConfig;
  memorySearch?: MemorySearchConfig;
  humanDelay?: HumanDelayConfig;
  runtime?: RuntimeConfig;
  sandbox?: SandboxConfig;
}

/* 获取单个 Agent 详情 */
async function getAgentDetail({
  requestBody,
}: LogicFuncProps<Record<string, unknown>, unknown>) {
  const { agentId } = (requestBody.body || requestBody.query || {}) as Record<
    string,
    unknown
  >;
  if (typeof agentId !== 'string' || !agentId.trim()) {
    return { success: false, error: 'agentId 参数缺失' };
  }

  try {
    const snapshot = await listAgentsSnapshot();
    const agent = snapshot.agents.find((a) => a.id === agentId);

    if (!agent) {
      return { success: false, error: 'Agent 不存在' };
    }

    /* 读取完整配置以获取高级选项 */
    const config = (await readOpenClawConfig()) as {
      agents?: {
        list?: Array<Record<string, unknown>>;
        defaults?: Record<string, unknown>;
      };
    };

    let identity: IdentityConfig | undefined;
    let subagents: SubagentConfig | undefined;
    let groupChat: GroupChatConfig | undefined;
    let skills: string[] | undefined;
    let thinkingDefault: string | undefined;
    let reasoningDefault: string | undefined;
    let fastModeDefault: boolean | undefined;
    let verboseDefault: string | undefined;
    let tools: ToolsConfig | undefined;
    let heartbeat: HeartbeatConfig | undefined;
    let memorySearch: MemorySearchConfig | undefined;
    let humanDelay: HumanDelayConfig | undefined;
    let runtime: RuntimeConfig | undefined;
    let sandbox: SandboxConfig | undefined;

    /* 从配置中查找 agent 的高级配置 */
    if (config.agents?.list && Array.isArray(config.agents.list)) {
      const agentConfig = config.agents.list.find(
        (entry) => entry.id === agentId || entry.id === agentId.toLowerCase(),
      );

      if (agentConfig) {
        /* 身份配置 */
        if (agentConfig.identity && typeof agentConfig.identity === 'object') {
          identity = agentConfig.identity as IdentityConfig;
        }

        /* 子智能体配置 */
        if (
          agentConfig.subagents &&
          typeof agentConfig.subagents === 'object'
        ) {
          subagents = agentConfig.subagents as SubagentConfig;
        }

        /* 群聊配置 */
        if (
          agentConfig.groupChat &&
          typeof agentConfig.groupChat === 'object'
        ) {
          groupChat = agentConfig.groupChat as GroupChatConfig;
        }

        /* 技能配置 */
        if (Array.isArray(agentConfig.skills)) {
          skills = agentConfig.skills.filter(
            (s): s is string => typeof s === 'string',
          );
        }

        /* 思考级别 */
        if (typeof agentConfig.thinkingDefault === 'string') {
          thinkingDefault = agentConfig.thinkingDefault;
        }

        /* 推理可见性 */
        if (typeof agentConfig.reasoningDefault === 'string') {
          reasoningDefault = agentConfig.reasoningDefault;
        }

        /* 快速模式 */
        if (typeof agentConfig.fastModeDefault === 'boolean') {
          fastModeDefault = agentConfig.fastModeDefault;
        }

        /* 详细模式 */
        if (typeof agentConfig.verboseDefault === 'string') {
          verboseDefault = agentConfig.verboseDefault;
        }

        /* 工具配置 */
        if (agentConfig.tools && typeof agentConfig.tools === 'object') {
          tools = agentConfig.tools as ToolsConfig;
        }

        /* 心跳配置 */
        if (agentConfig.heartbeat && typeof agentConfig.heartbeat === 'object') {
          heartbeat = agentConfig.heartbeat as HeartbeatConfig;
        }

        /* 记忆搜索配置 */
        if (agentConfig.memorySearch && typeof agentConfig.memorySearch === 'object') {
          memorySearch = agentConfig.memorySearch as MemorySearchConfig;
        }

        /* 人类延迟配置 */
        if (agentConfig.humanDelay && typeof agentConfig.humanDelay === 'object') {
          humanDelay = agentConfig.humanDelay as HumanDelayConfig;
        }

        /* 运行时配置 */
        if (agentConfig.runtime && typeof agentConfig.runtime === 'object') {
          runtime = agentConfig.runtime as RuntimeConfig;
        }

        /* 沙箱配置 */
        if (agentConfig.sandbox && typeof agentConfig.sandbox === 'object') {
          sandbox = agentConfig.sandbox as SandboxConfig;
        }
      }
    }

    const detail: AgentDetail = {
      ...agent,
      identity,
      subagents,
      groupChat,
      skills,
      thinkingDefault,
      reasoningDefault,
      fastModeDefault,
      verboseDefault,
      tools,
      heartbeat,
      memorySearch,
      humanDelay,
      runtime,
      sandbox,
    };

    return { success: true, agent: detail };
  } catch (error) {
    return { success: false, error: String(error) };
  }
}

export default getAgentDetail;
