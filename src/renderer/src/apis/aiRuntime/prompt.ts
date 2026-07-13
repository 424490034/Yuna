// info Prompt 管理器前端 API hooks
// info 使用 useRequest 与 nodeServer 通信

import { useRequest } from '../../hooks/useRequest';
import { NodeIPCServerUrl } from '../../consts/request';

// info Prompt 类型
export interface Prompt {
  id: string;
  title: string;
  content: string;
  orderKey: string;
  createdAt: string;
  updatedAt: string;
}

// info 获取 Prompt 列表（自动加载）
export const usePromptList = () =>
  useRequest<{
    data: Prompt[];
  }>(
    {
      url: NodeIPCServerUrl.PromptList,
      method: 'post',
    },
    { manual: false },
  );

// info 获取 Prompt 详情（手动触发）
export const usePromptDetail = () =>
  useRequest<{ data: Prompt | null }, { id: string }>(
    {
      url: NodeIPCServerUrl.PromptDetail,
      method: 'post',
    },
    { manual: true },
  );

// info 创建 Prompt（手动触发）
export const usePromptCreate = () =>
  useRequest<{ data: Prompt }, { title: string; content: string }>(
    {
      url: NodeIPCServerUrl.PromptCreate,
      method: 'post',
    },
    { manual: true },
  );

// info 更新 Prompt（手动触发）
export const usePromptUpdate = () =>
  useRequest<{ data: Prompt }, { id: string; title?: string; content?: string }>(
    {
      url: NodeIPCServerUrl.PromptUpdate,
      method: 'post',
    },
    { manual: true },
  );

// info 删除 Prompt（手动触发）
export const usePromptDelete = () =>
  useRequest<{ data: { ok: boolean } }, { id: string }>(
    {
      url: NodeIPCServerUrl.PromptDelete,
      method: 'post',
    },
    { manual: true },
  );