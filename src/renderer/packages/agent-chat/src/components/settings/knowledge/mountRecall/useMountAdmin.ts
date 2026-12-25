// info 挂载管理数据 hook：挂载列表 + 知识库列表 + 保存/删除动作
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  useKnowledgeMountDelete,
  useKnowledgeMountList,
  useKnowledgeMountSave,
  type KnowledgeMountDraft,
  type KnowledgeMountRecord,
} from '../../../../apis/knowledgeMount';
import { useKnowledgeBaseList, type KnowledgeBaseSummary } from '../../../../apis/knowledgeBase';

// info hook 入参
export interface UseMountAdminParams {
  /** 弹窗是否打开（打开时刷新） */
  open: boolean;
  /** 当前会话 ID（解析有效挂载/快捷填入） */
  threadId?: string | null;
  /** 当前工作区根路径（解析项目挂载/快捷填入） */
  workspaceRoot?: string | null;
}

// info hook 返回值
export interface MountAdminController {
  bases: KnowledgeBaseSummary[];
  mounts: KnowledgeMountRecord[];
  loading: boolean;
  refresh: () => Promise<void>;
  save: (draft: KnowledgeMountDraft) => Promise<void>;
  remove: (id: string) => Promise<void>;
}

/** 挂载管理数据 Hook */
export function useMountAdmin(params: UseMountAdminParams): MountAdminController {
  const { open, threadId, workspaceRoot } = params;
  const [bases, setBases] = useState<KnowledgeBaseSummary[]>([]);
  const [mounts, setMounts] = useState<KnowledgeMountRecord[]>([]);
  const [loading, setLoading] = useState(false);
  const [, fetchMounts] = useKnowledgeMountList();
  const [, fetchBases] = useKnowledgeBaseList();
  const [, saveMountReq] = useKnowledgeMountSave();
  const [, deleteMountReq] = useKnowledgeMountDelete();
  // info 请求函数存 ref，避免把 useCallback 函数放入 effect 依赖
  const fetchMountsRef = useRef(fetchMounts);
  const fetchBasesRef = useRef(fetchBases);
  const saveReqRef = useRef(saveMountReq);
  const deleteReqRef = useRef(deleteMountReq);
  fetchMountsRef.current = fetchMounts;
  fetchBasesRef.current = fetchBases;
  saveReqRef.current = saveMountReq;
  deleteReqRef.current = deleteMountReq;

  /** 刷新挂载、有效挂载与知识库列表 */
  const refresh = useCallback(async (): Promise<void> => {
    setLoading(true);
    try {
      const [mountResp, baseResp] = await Promise.all([
        fetchMountsRef.current({
          data: {
            ...(threadId ? { threadId } : {}),
            ...(workspaceRoot ? { workspaceRoot } : {}),
          },
        }),
        fetchBasesRef.current({ data: { page: 1, pageSize: 200 } }),
      ]);
      setMounts(mountResp?.data?.mounts ?? []);
      setBases((baseResp?.data?.list ?? []) as KnowledgeBaseSummary[]);
    } finally {
      setLoading(false);
    }
  }, [threadId, workspaceRoot]);

  /** 打开弹窗时加载数据 */
  useEffect(() => {
    if (open) {
      void refresh().catch(() => undefined);
    }
  }, [open, refresh]);

  /** 保存挂载并刷新 */
  const save = useCallback(
    async (draft: KnowledgeMountDraft): Promise<void> => {
      await saveReqRef.current({ data: { mount: draft } });
      await refresh();
    },
    [refresh],
  );

  /** 删除挂载并刷新 */
  const remove = useCallback(
    async (id: string): Promise<void> => {
      await deleteReqRef.current({ data: { id } });
      await refresh();
    },
    [refresh],
  );

  return { bases, mounts, loading, refresh, save, remove };
}
