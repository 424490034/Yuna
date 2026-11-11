/**
 * useAgentPersonas — 多人设列表、生效状态与 CRUD 操作 Hook。
 *
 * 数据源为 /ide/settings-actions/rpc 的 settings:agentPersona* action；
 * 所有写操作成功后刷新列表并等待主进程广播后新轮生效。
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import type {
  PersonaConfigShape,
  PersonaEffectiveState,
  PersonaFileSet,
  PersonaListState,
  PersonaMatchedBy,
  PersonaSummary,
  WorkspaceTarget,
} from '../../../../../../../shared/ide/personaSettings';

/** 人设 RPC 响应 */
type PersonaRpcResult = {
  /** 是否成功 */
  ok?: boolean;
  /** 错误说明 */
  error?: string;
  /** 注册表与生效状态 */
  registry?: PersonaListState['registry'];
  /** 生效人设标识 */
  effectivePersonaId?: string;
  /** 命中方式 */
  matchedBy?: PersonaMatchedBy;
  /** 人设摘要 */
  summary?: PersonaSummary;
  /** 人设配置 */
  config?: PersonaConfigShape;
  /** 人设文件 */
  files?: PersonaFileSet;
  /** 单人设响应 */
  persona?: PersonaSummary;
  /** 生效人设完整响应 */
  personaId?: string;
};

/** Hook 返回 */
export interface UseAgentPersonasResult {
  /** 注册表 */
  registry: PersonaListState['registry'] | null;
  /** 当前生效人设标识 */
  effectivePersonaId: string;
  /** 命中方式 */
  matchedBy: PersonaMatchedBy;
  /** 加载中 */
  loading: boolean;
  /** 错误信息 */
  error: string | null;
  /** 刷新列表 */
  refresh: () => Promise<void>;
  /** 创建人设 */
  createPersona: (input?: {
    name?: string;
    libraryId?: string;
    config?: Partial<PersonaConfigShape>;
  }) => Promise<PersonaSummary | null>;
  /** 复制到主库 */
  copyToOriginal: (id: string) => Promise<PersonaSummary | null>;
  /** 设置线程覆盖 */
  setThreadOverride: (threadId: string, id: string) => Promise<boolean>;
  /** 清除线程覆盖 */
  clearThreadOverride: (threadId: string) => Promise<boolean>;
  /** 更新人设 */
  updatePersona: (input: {
    id: string;
    name?: string;
    config?: Partial<PersonaConfigShape>;
    targets?: WorkspaceTarget[];
  }) => Promise<PersonaSummary | null>;
  /** 删除人设 */
  deletePersona: (id: string) => Promise<boolean>;
  /** 启用/停用 */
  setEnabled: (id: string, enabled: boolean) => Promise<boolean>;
  /** 设置全局生效 */
  setActive: (id: string) => Promise<boolean>;
  /** 读取单个人设 */
  getPersona: (id: string) => Promise<{
    summary: PersonaSummary;
    config: PersonaConfigShape;
    files: PersonaFileSet;
  } | null>;
  /** 写入人设文件 */
  writeFile: (id: string, file: keyof PersonaFileSet, content: string) => Promise<boolean>;
  /** 设置非 IDE 跟随开关 */
  setFollowOtherRuntimes: (enabled: boolean) => Promise<boolean>;
  /** 设置 ST 总开关 */
  setStCompat: (enabled: boolean) => Promise<boolean>;
  /** 读取当前工作区生效人设 */
  getEffective: (threadId?: string) => Promise<PersonaEffectiveState | null>;
}

/**
 * 多人设 Hook
 * @param shell yunaShell
 */
export function useAgentPersonas(
  shell: NonNullable<Window['yunaShell']> | null,
): UseAgentPersonasResult {
  const [registry, setRegistry] = useState<PersonaListState['registry'] | null>(null);
  const [effectivePersonaId, setEffectivePersonaId] = useState('default');
  const [matchedBy, setMatchedBy] = useState<PersonaMatchedBy>('global');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  /**
   * 调用人设 RPC
   * @param action action 名
   * @param payload 载荷
   * @returns 响应
   */
  const call = useCallback(
    async (action: string, payload: Record<string, unknown> = {}): Promise<PersonaRpcResult> => {
      if (!shell) {
        return { ok: false, error: 'shell-unavailable' };
      }
      try {
        const result = await shell.invoke(action, payload);
        return (result ?? {}) as PersonaRpcResult;
      } catch (err) {
        return { ok: false, error: err instanceof Error ? err.message : String(err) };
      }
    },
    [shell],
  );

  /**
   * 应用列表响应
   * @param result 响应
   */
  const applyList = useCallback((result: PersonaRpcResult): void => {
    if (result.ok && result.registry) {
      setRegistry(result.registry);
      setEffectivePersonaId(result.effectivePersonaId ?? result.registry.activePersonaId);
      setMatchedBy(
        result.matchedBy === 'workspace' || result.matchedBy === 'thread'
          ? result.matchedBy
          : 'global',
      );
      setError(null);
      return;
    }
    setError(result.error ?? 'persona-list-failed');
  }, []);

  /** 刷新列表 */
  const refresh = useCallback(async (): Promise<void> => {
    setLoading(true);
    try {
      applyList(await call('settings:agentPersonaList'));
    } finally {
      setLoading(false);
    }
  }, [applyList, call]);

  /**
   * 执行写操作并刷新
   * @param action action 名
   * @param payload 载荷
   * @returns 是否成功
   */
  const mutate = useCallback(
    async (action: string, payload: Record<string, unknown>): Promise<PersonaRpcResult> => {
      setLoading(true);
      try {
        const result = await call(action, payload);
        if (!result.ok) {
          setError(result.error ?? 'persona-action-failed');
          return result;
        }
        applyList(await call('settings:agentPersonaList'));
        return result;
      } finally {
        setLoading(false);
      }
    },
    [applyList, call],
  );

  /** 创建人设 */
  const createPersona = useCallback(
    async (input?: {
      name?: string;
      libraryId?: string;
      config?: Partial<PersonaConfigShape>;
    }): Promise<PersonaSummary | null> => {
      const result = await mutate('settings:agentPersonaCreate', {
        ...(input?.name ? { name: input.name } : {}),
        ...(input?.libraryId ? { libraryId: input.libraryId } : {}),
        ...(input?.config ? { config: input.config } : {}),
      });
      return result.ok && result.persona ? result.persona : null;
    },
    [mutate],
  );

  /** 复制到主库 */
  const copyToOriginal = useCallback(
    async (id: string): Promise<PersonaSummary | null> => {
      const result = await mutate('settings:agentPersonaCopyToOriginal', { id });
      return result.ok && result.persona ? result.persona : null;
    },
    [mutate],
  );

  /** 设置线程覆盖 */
  const setThreadOverride = useCallback(
    async (threadId: string, id: string): Promise<boolean> => {
      const result = await mutate('settings:agentPersonaSetThreadOverride', {
        threadId,
        id,
      });
      return result.ok === true;
    },
    [mutate],
  );

  /** 清除线程覆盖 */
  const clearThreadOverride = useCallback(
    async (threadId: string): Promise<boolean> => {
      const result = await mutate('settings:agentPersonaClearThreadOverride', { threadId });
      return result.ok === true;
    },
    [mutate],
  );

  /** 更新人设 */
  const updatePersona = useCallback(
    async (input: {
      id: string;
      name?: string;
      config?: Partial<PersonaConfigShape>;
      targets?: WorkspaceTarget[];
    }): Promise<PersonaSummary | null> => {
      const result = await mutate('settings:agentPersonaUpdate', { ...input });
      return result.ok && result.persona ? result.persona : null;
    },
    [mutate],
  );

  /** 删除人设 */
  const deletePersona = useCallback(
    async (id: string): Promise<boolean> => {
      const result = await mutate('settings:agentPersonaDelete', { id });
      return result.ok === true;
    },
    [mutate],
  );

  /** 启用/停用 */
  const setEnabled = useCallback(
    async (id: string, enabled: boolean): Promise<boolean> => {
      const result = await mutate('settings:agentPersonaSetEnabled', { id, enabled });
      return result.ok === true;
    },
    [mutate],
  );

  /** 设置全局生效 */
  const setActive = useCallback(
    async (id: string): Promise<boolean> => {
      const result = await mutate('settings:agentPersonaSetActive', { id });
      return result.ok === true;
    },
    [mutate],
  );

  /** 读取单个人设 */
  const getPersona = useCallback(
    async (
      id: string,
    ): Promise<{ summary: PersonaSummary; config: PersonaConfigShape; files: PersonaFileSet } | null> => {
      const result = await call('settings:agentPersonaGet', { id });
      if (!result.ok || !result.summary || !result.config) {
        return null;
      }
      return {
        summary: result.summary,
        config: result.config,
        files: result.files ?? { IDENTITY: '', SOUL: '', AGENTS: '', USER: '' },
      };
    },
    [call],
  );

  /** 写入人设文件 */
  const writeFile = useCallback(
    async (id: string, file: keyof PersonaFileSet, content: string): Promise<boolean> => {
      const result = await mutate('settings:agentPersonaWriteFile', { id, file, content });
      return result.ok === true;
    },
    [mutate],
  );

  /** 设置非 IDE 跟随开关 */
  const setFollowOtherRuntimes = useCallback(
    async (enabled: boolean): Promise<boolean> => {
      const result = await mutate('settings:agentPersonaSetFollowOtherRuntimes', { enabled });
      return result.ok === true;
    },
    [mutate],
  );

  /** 设置 ST 总开关 */
  const setStCompat = useCallback(
    async (enabled: boolean): Promise<boolean> => {
      const result = await mutate('settings:agentPersonaSetStCompat', { enabled });
      return result.ok === true;
    },
    [mutate],
  );

  /** 读取当前工作区生效人设 */
  const getEffective = useCallback(
    async (threadId?: string): Promise<PersonaEffectiveState | null> => {
      const result = await call(
        'settings:agentPersonaEffective',
        threadId ? { threadId } : {},
      );
      if (!result.ok || !result.summary || !result.config || !result.personaId) {
        return null;
      }
      return {
        personaId: result.personaId,
        matchedBy:
          result.matchedBy === 'workspace' || result.matchedBy === 'thread'
            ? result.matchedBy
            : 'global',
        summary: result.summary,
        config: result.config,
      };
    },
    [call],
  );

  // info 首次挂载与 shell 变化时拉取列表
  useEffect(() => {
    void refresh();
  }, [refresh]);

  return useMemo(
    () => ({
      registry,
      effectivePersonaId,
      matchedBy,
      loading,
      error,
      refresh,
      createPersona,
      copyToOriginal,
      updatePersona,
      deletePersona,
      setEnabled,
      setActive,
      setThreadOverride,
      clearThreadOverride,
      getPersona,
      writeFile,
      setFollowOtherRuntimes,
      setStCompat,
      getEffective,
    }),
    [
      registry,
      effectivePersonaId,
      matchedBy,
      loading,
      error,
      refresh,
      createPersona,
      copyToOriginal,
      updatePersona,
      deletePersona,
      setEnabled,
      setActive,
      setThreadOverride,
      clearThreadOverride,
      getPersona,
      writeFile,
      setFollowOtherRuntimes,
      setStCompat,
      getEffective,
    ],
  );
}
