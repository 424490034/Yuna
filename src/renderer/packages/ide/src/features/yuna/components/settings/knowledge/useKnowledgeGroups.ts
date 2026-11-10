// info 知识库分组状态与增删改
import { useCallback, useEffect, useRef, useState } from 'react';
import { message } from 'antd';
import {
  useKnowledgeGroupCreate,
  useKnowledgeGroupDelete,
  useKnowledgeGroupList,
  useKnowledgeGroupRename,
} from '../../../apis/knowledgeBase';
import type { KnowledgeGroup } from '../../../apis/knowledgeTypes';

/** 分组控制器 */
export interface KnowledgeGroupsController {
  /** 分组列表 */
  groups: KnowledgeGroup[];
  /** 加载中 */
  loading: boolean;
  /** 重新加载 */
  reload: () => Promise<void>;
  /** 创建分组 */
  create: (name: string) => Promise<boolean>;
  /** 重命名分组 */
  rename: (groupId: string, name: string) => Promise<boolean>;
  /** 删除分组 */
  remove: (groupId: string) => Promise<boolean>;
}

/** 分组状态 Hook */
export function useKnowledgeGroups(): KnowledgeGroupsController {
  const [groups, setGroups] = useState<KnowledgeGroup[]>([]);
  const [loading, setLoading] = useState(false);
  const [, fetchGroups] = useKnowledgeGroupList();
  const [, createGroup] = useKnowledgeGroupCreate();
  const [, renameGroup] = useKnowledgeGroupRename();
  const [, deleteGroup] = useKnowledgeGroupDelete();
  const fetchRef = useRef(fetchGroups);
  fetchRef.current = fetchGroups;

  /** 加载分组列表 */
  const reload = useCallback(async (): Promise<void> => {
    setLoading(true);
    try {
      const result = await fetchRef.current({ data: undefined });
      setGroups(result?.data ?? []);
    } catch {
      setGroups([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void reload();
  }, [reload]);

  /** 创建分组 */
  const create = useCallback(
    async (name: string): Promise<boolean> => {
      const trimmed = name.trim();
      if (!trimmed) return false;
      try {
        await createGroup({ data: { name: trimmed } });
        message.success('分组创建成功');
        await reload();
        return true;
      } catch {
        message.error('分组创建失败');
        return false;
      }
    },
    [createGroup, reload],
  );

  /** 重命名分组 */
  const rename = useCallback(
    async (groupId: string, name: string): Promise<boolean> => {
      const trimmed = name.trim();
      if (!trimmed) return false;
      try {
        await renameGroup({ data: { id: groupId, name: trimmed } });
        message.success('分组重命名成功');
        await reload();
        return true;
      } catch {
        message.error('分组重命名失败');
        return false;
      }
    },
    [reload, renameGroup],
  );

  /** 删除分组 */
  const remove = useCallback(
    async (groupId: string): Promise<boolean> => {
      try {
        await deleteGroup({ data: { id: groupId } });
        message.success('分组已删除');
        await reload();
        return true;
      } catch {
        message.error('分组删除失败');
        return false;
      }
    },
    [deleteGroup, reload],
  );

  return { groups, loading, reload, create, rename, remove };
}
