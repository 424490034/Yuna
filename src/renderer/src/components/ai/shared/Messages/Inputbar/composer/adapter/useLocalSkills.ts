// info 本地技能 hook — 获取 5 级来源完整技能列表
// info 对接 /openclaw/skills/list-local 端点,供 Composer 快速面板分组展示

import { useEffect, useState } from 'react';
import { NodeIPCServerUrl } from '../../../../../../../consts/request';
import { useRequest } from '../../../../../../../hooks/useRequest';

// info 本地技能记录(与主进程 LocalSkillRecord 对齐)
export interface LocalSkillRecord {
  // info 唯一标识
  id: string;
  // info slug(可选)
  slug?: string;
  // info 显示名称
  name: string;
  // info 描述
  description: string;
  // info 是否启用
  enabled: boolean;
  // info 图标
  icon?: string;
  // info 版本号
  version?: string;
  // info 作者
  author?: string;
  // info 是否核心技能
  isCore?: boolean;
  // info 是否内置
  isBundled?: boolean;
  // info 来源(openclaw-workspace/agents-skills-project/agents-skills-personal/openclaw-managed/openclaw-bundled)
  source?: string;
  // info 基目录
  baseDir?: string;
  // info SKILL.md 路径
  filePath?: string;
}

// info 本地技能列表响应
interface LocalSkillsResponse {
  success?: boolean;
  skills?: LocalSkillRecord[];
  error?: string;
}

// info 获取本地技能列表
export function useLocalSkills(): {
  skills: LocalSkillRecord[];
  refresh: () => Promise<void>;
  isLoading: boolean;
} {
  const [res, run] = useRequest<LocalSkillsResponse>({
    url: NodeIPCServerUrl.OpenClawSkillsListLocal,
    method: 'post',
  });
  const [skills, setSkills] = useState<LocalSkillRecord[]>([]);

  // info 拉取技能列表
  const refresh = async (): Promise<void> => {
    try {
      const axiosRes = await run();
      const list = axiosRes?.data?.skills ?? [];
      setSkills(list);
    } catch {
      // info 静默降级,保持空列表
    }
  };

  useEffect(() => {
    void refresh();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return { skills, refresh, isLoading: res?.loading ?? false };
}
