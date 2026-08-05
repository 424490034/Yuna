import type { AIKKConfig } from '../../../../types/ai/aikkTypes';
import { AI_KK_SKILLS_PATH } from '../../../../../../config/config';
import { listAgentsSnapshot } from '../../../../../openclaw/utils/agent-config';
import { expandPath } from '../../../../../openclaw/utils/paths';

/** OpenClaw 默认工作区路径（main agent，Gateway 引导文件读取目录） */
export const DEFAULT_OPENCLAW_WORKSPACE = '~/.openclaw/workspace';

/**
 * 解析 aiKK 部署目标目录
 * OpenClaw Gateway 从 agent.workspace（而非 agent.agentDir）读取 AGENTS.md/SOUL.md 等引导文件，
 * 因此 aiKK 生成的人设文件必须写入 workspace 才能被 Agent 加载。
 * 优先级：绑定 Agent 的 workspace > main agent 的 workspace > 用户显式配置目录 > OpenClaw 默认工作区。
 */
export async function resolveAiKKWorkspaceDir(
  config: AIKKConfig,
): Promise<string> {
  try {
    const snapshot = await listAgentsSnapshot();
    /* 已绑定 Agent：写入该 Agent 的 workspace */
    if (config.agentId) {
      const agent = snapshot.agents.find((a) => a.id === config.agentId);
      if (agent?.workspace) {
        return expandPath(agent.workspace);
      }
    } else {
      /* 未绑定 Agent：写入 main agent 的默认工作区 */
      const mainAgent = snapshot.agents.find((a) => a.id === 'main');
      if (mainAgent?.workspace) {
        return expandPath(mainAgent.workspace);
      }
    }
  } catch {
    /* Agent 快照获取失败，走兜底逻辑 */
  }

  /* 用户显式配置了非默认目录时尊重该配置，否则使用 OpenClaw 默认工作区 */
  if (config.workspaceDir && config.workspaceDir !== AI_KK_SKILLS_PATH) {
    return expandPath(config.workspaceDir);
  }
  return expandPath(DEFAULT_OPENCLAW_WORKSPACE);
}
