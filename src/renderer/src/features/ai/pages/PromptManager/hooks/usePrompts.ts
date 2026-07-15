// info Prompt 管理器页面 Hook
// info 封装 crud 操作与状态管理

import { useState, useCallback } from 'react';
import { Modal } from 'antd';
import {
  usePromptList,
  usePromptCreate,
  usePromptUpdate,
  usePromptDelete,
} from '../../../../../apis/aiRuntime/prompt';
import type { Prompt, PromptFormData } from '../types';

const { confirm } = Modal;

export function usePrompts() {
  const [search, setSearch] = useState('');
  const [editPrompt, setEditPrompt] = useState<Prompt | null>(null);
  const [editDialogOpen, setEditDialogOpen] = useState(false);
  const [saving, setSaving] = useState(false);

  // info API hooks
  const [listResult, listFetch] = usePromptList();
  const [, createFetch] = usePromptCreate();
  const [, updateFetch] = usePromptUpdate();
  const [, deleteFetch] = usePromptDelete();

  // info 刷新列表
  const refresh = useCallback(async () => {
    await listFetch();
  }, [listFetch]);

  // info 打开创建弹窗
  const openCreate = useCallback(() => {
    setEditPrompt(null);
    setEditDialogOpen(true);
  }, []);

  // info 打开编辑弹窗
  const openEdit = useCallback((prompt: Prompt) => {
    setEditPrompt(prompt);
    setEditDialogOpen(true);
  }, []);

  // info 关闭编辑弹窗
  const closeEdit = useCallback(() => {
    if (saving) return;
    setEditDialogOpen(false);
    setEditPrompt(null);
  }, [saving]);

  // info 保存（创建/更新）
  const save = useCallback(
    async (data: PromptFormData) => {
      setSaving(true);
      try {
        if (editPrompt) {
          await updateFetch({ data: { id: editPrompt.id, title: data.title, content: data.content } });
        } else {
          await createFetch({ data: { title: data.title, content: data.content } });
        }
        setEditDialogOpen(false);
        setEditPrompt(null);
        await refresh();
      } finally {
        setSaving(false);
      }
    },
    [editPrompt, updateFetch, createFetch, refresh],
  );

  // info 删除确认弹窗
  const handleDelete = useCallback(
    (prompt: Prompt) => {
      confirm({
        title: '确认删除',
        content: `确定要删除 Prompt「${prompt.title}」吗？`,
        okText: '删除',
        okType: 'danger',
        cancelText: '取消',
        onOk: async () => {
          await deleteFetch({ data: { id: prompt.id } });
          await refresh();
        },
      });
    },
    [deleteFetch, refresh],
  );

  return {
    // info 状态
    search,
    setSearch,
    editPrompt,
    editDialogOpen,
    saving,
    listResult,
    // info 操作
    openCreate,
    openEdit,
    closeEdit,
    save,
    handleDelete,
    refresh,
  };
}