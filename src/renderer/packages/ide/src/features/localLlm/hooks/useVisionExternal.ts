/**
 * 视觉外部 MCP / Skill 接入状态管理 hook。
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import type { VisionExtConfigView } from '../../../../../../../shared/localLlm/vision';
import { localLlmApi } from '../apis/localLlmApi';

// 空初始视图
const EMPTY_VIEW: VisionExtConfigView = {
  mcpServers: [],
  skills: [],
  enabledServerIds: [],
  enabledSkillIds: [],
};

// 外部接入配置 hook
export function useVisionExternal() {
  const [view, setView] = useState<VisionExtConfigView>(EMPTY_VIEW);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const busyRef = useRef(false);

  // 首次进入拉取配置
  useEffect(() => {
    let alive = true;
    localLlmApi.visionExtList()
      .then((v) => { if (alive) setView(v); })
      .catch(() => { if (alive) setError('加载外部 MCP / Skill 配置失败'); })
      .finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, []);

  // 手动刷新宿主 MCP 列表
  const refresh = useCallback(async () => {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    try {
      setView(await localLlmApi.visionExtList());
    } catch {
      setError('刷新外部 MCP 列表失败');
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }, []);

  // 执行一次外部扩展保存操作并同步视图
  const runOp = useCallback(async (fn: () => Promise<VisionExtConfigView>) => {
    if (busyRef.current) return false;
    busyRef.current = true;
    setBusy(true);
    setError(null);
    try {
      setView(await fn());
      return true;
    } catch {
      setError('操作外部 MCP / Skill 配置失败');
      return false;
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }, []);

  // 切换 MCP 勾选（乐观更新并立即持久化）
  const toggleServer = useCallback((serverId: string) => {
    if (busyRef.current) return;
    const next = view.enabledServerIds.includes(serverId)
      ? view.enabledServerIds.filter((id) => id !== serverId)
      : [...view.enabledServerIds, serverId];
    setView((prev) => ({ ...prev, enabledServerIds: next }));
    void localLlmApi.visionExtSave({ enabledServerIds: next })
      .then(setView)
      .catch(() => setError('保存 MCP 勾选失败'));
  }, [view.enabledServerIds]);

  // 切换 Skill 勾选
  const toggleSkill = useCallback((skillId: string) => {
    if (busyRef.current) return;
    const next = view.enabledSkillIds.includes(skillId)
      ? view.enabledSkillIds.filter((id) => id !== skillId)
      : [...view.enabledSkillIds, skillId];
    setView((prev) => ({ ...prev, enabledSkillIds: next }));
    void localLlmApi.visionExtSave({ enabledSkillIds: next })
      .then(setView)
      .catch(() => setError('保存 Skill 勾选失败'));
  }, [view.enabledSkillIds]);

  // 添加外部 MCP 服务器（注册进宿主并自动勾选）
  const addMcp = useCallback(async (input: {
    name: string;
    transport: 'stdio' | 'streamableHttp' | 'sse';
    command?: string;
    args?: string[];
    baseUrl?: string;
  }): Promise<boolean> => {
    if (busyRef.current) return false;
    busyRef.current = true;
    setBusy(true);
    setError(null);
    try {
      const res = await localLlmApi.visionExtAddMcp(input);
      if (!res.ok || !res.view) {
        setError(res.error || '添加外部 MCP 失败');
        return false;
      }
      setView(res.view);
      return true;
    } catch {
      setError('添加外部 MCP 请求异常');
      return false;
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }, []);

  // 导入 SKILL.md 文件夹或添加自定义 Skill
  const addSkill = useCallback(async (input: { name?: string; content?: string; pickFolder?: boolean }): Promise<boolean> => {
    if (busyRef.current) return false;
    busyRef.current = true;
    setBusy(true);
    setError(null);
    try {
      const res = await localLlmApi.visionExtAddSkill(input);
      if (!res.ok) {
        setError(res.error || '添加 Skill 失败');
        return false;
      }
      if (res.view) setView(res.view);
      return true;
    } catch {
      setError('添加 Skill 请求异常');
      return false;
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }, []);

  // 移除自定义 Skill 或本卡片新增的外部 MCP
  const removeItem = useCallback(async (kind: 'skill' | 'mcp', id: string) => {
    if (kind === 'skill') {
      await runOp(() => localLlmApi.visionExtSave({ removeSkillId: id }));
    } else {
      await runOp(() => localLlmApi.visionExtSave({ removeMcpId: id }));
    }
  }, [runOp]);

  return { view, loading, busy, error, setError, refresh, toggleServer, toggleSkill, addMcp, addSkill, removeItem };
}
