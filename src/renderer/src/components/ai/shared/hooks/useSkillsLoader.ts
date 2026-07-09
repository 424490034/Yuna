import { useMemo, useCallback } from 'react';
import { useRequest } from '../../../../hooks/useRequest';
import type { SkillInfo } from '../types';

// info Skills 加载 Hook 参数
interface UseSkillsLoaderParams {
  // info Skills API 端点
  endpoint: string;
}

// info Skills 加载 Hook 返回值
interface UseSkillsLoaderResult {
  // info Skills 列表
  skills: SkillInfo[];
  // info 是否加载中
  loading: boolean;
  // info 错误信息
  error: string | null;
  // info 重试
  retry: () => void;
}

// info Skills 列表响应
interface SkillsResponse {
  data: {
    skills: Array<{
      slug: string;
      name: string;
      description: string;
      enabled: boolean;
    }>;
  };
}

// info 加载并管理 Skills 列表
export function useSkillsLoader(params: UseSkillsLoaderParams): UseSkillsLoaderResult {
  const { endpoint } = params;

  const [{ data, loading, error }, fetch] = useRequest<SkillsResponse>(
    {
      url: endpoint,
      method: 'post',
    },
    { manual: false },
  );

  const skills = useMemo<SkillInfo[]>(() => {
    if (!data?.data?.skills) return [];

    return data.data.skills.map((s: { slug: string; name: string; description: string; enabled: boolean }) => ({
      slug: s.slug,
      name: s.name,
      description: s.description,
      enabled: s.enabled,
    }));
  }, [data]);

  const retry = useCallback(() => {
    fetch();
  }, [fetch]);

  const errorMessage = useMemo(() => {
    if (!error) return null;

    return (error as { message?: string })?.message ?? 'Skills 加载失败';
  }, [error]);

  return { skills, loading, error: errorMessage, retry };
}
