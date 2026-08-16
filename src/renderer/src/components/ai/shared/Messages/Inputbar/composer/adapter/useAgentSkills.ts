// info Agent 技能 hook
// info 对接 openclaw skills quick-access 端点获取 Agent 可用技能，提供会话级斜杠命令

import { useCallback, useEffect, useState } from 'react';
import { NodeIPCServerUrl } from '../../../../../../../consts/request';
import { useRequest } from '../../../../../../../hooks/useRequest';
import { getBuiltinSlashCommands } from '../../../../../../../../../shared/ai/agentSlashCommands';

// info Agent 技能实体
export interface AgentSkill {
  // info 技能名称
  name: string;
  // info 技能描述
  description?: string;
  // info 技能文件名
  filename: string;
  // info 技能来源
  source?: string;
  // info 优先级
  priority?: 'P0' | 'P1';
}

// info 快捷技能响应
interface QuickAccessSkillResponse {
  success?: boolean;
  skills?: Array<{
    name: string;
    description?: string;
    source?: string;
    sourceLabel?: string;
    baseDir?: string;
    manifestPath?: string;
    priority?: 'P0' | 'P1';
    enabled?: boolean;
  }>;
  error?: string;
}

// info 加载 Agent 可用技能列表
export function useAvailableSkills(
  agentId: string,
  _workspacePath?: string,
): {
  skills: AgentSkill[];
  refresh: () => Promise<void>;
  isLoading: boolean;
} {
  const [res, run] = useRequest<QuickAccessSkillResponse, { agentId?: string }>(
    {
      url: NodeIPCServerUrl.OpenClawSkillsQuickAccess,
      method: 'post',
    },
    { manual: true },
  );
  const [skills, setSkills] = useState<AgentSkill[]>([]);

  // info 拉取技能列表并转换为 AgentSkill
  const refresh = useCallback(async (): Promise<void> => {
    try {
      const axiosRes = await run({ data: agentId ? { agentId } : {} });
      const list = axiosRes?.data?.skills ?? [];
      setSkills(
        list.map((skill) => ({
          name: skill.name,
          description: skill.description,
          filename: skill.manifestPath ?? skill.baseDir ?? skill.name,
          source: skill.source ?? skill.sourceLabel,
          priority: skill.priority,
        })),
      );
    } catch {
      // info 静默降级，保持空列表
    }
  }, [agentId, run]);

  useEffect(() => {
    void refresh();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [agentId]);

  return { skills, refresh, isLoading: res?.loading ?? false };
}

// info Agent 会话级斜杠命令
// info 依据 Agent 类型从共享层获取内置斜杠命令（claude-code 提供 /clear /compact /context /usage，其他类型为空）
export function useAgentSessionSlashCommands(agentType?: string): string[] {
  return getBuiltinSlashCommands(agentType).map((cmd) => cmd.command);
}
