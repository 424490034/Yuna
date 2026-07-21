// info 向量模型配置管理 API hooks
import { NodeIPCServerUrl } from '../../consts/request';
import { useRequest } from '../../hooks/useRequest';

// info 向量模型配置数据类型（与后端 VectorModelConfig 保持一致）
export interface VectorModelConfig {
  id: number;
  name: string; // 显示名称，如 "OpenAI Embedding"
  provider: string; // 提供商，如 "openai"
  modelId: string; // 实际模型 ID，如 "text-embedding-3-small"
  apiKey: string; // 访问密钥
  baseUrl: string; // API 地址
  protocol: 'openai-compatible' | 'cohere' | 'custom'; // 协议
  dimensions: number; // 向量维度
  purpose: 'embedding' | 'rerank' | 'both'; // 用途
  createdAt: number;
  updatedAt: number;
  lastTestAt?: number; // 上次连通性测试时间
  lastTestStatus?: 'success' | 'failed'; // 上次测试结果
}

// info 创建向量模型配置的入参
export type CreateVectorModelData = Omit<
  VectorModelConfig,
  'id' | 'createdAt' | 'updatedAt'
>;

// info 更新向量模型配置的入参
export type UpdateVectorModelData = Partial<
  Omit<VectorModelConfig, 'id' | 'createdAt' | 'updatedAt'>
> & { id: number };

// info 连通性测试请求参数
export type VectorModelTestRequest = {
  id: number;
  baseUrl: string;
  apiKey: string;
  modelId: string;
};

// info 连通性测试结果
export type VectorModelTestResult = {
  success: boolean;
  message: string;
};

// info 查询所有向量模型配置列表
export const useAIKnowledgeVectorModelList = () =>
  useRequest<VectorModelConfig[], void>(
    {
      url: NodeIPCServerUrl.AIKnowledgeVectorModelList,
      method: 'post',
    },
    { manual: true },
  );

// info 创建向量模型配置
export const useAIKnowledgeVectorModelCreate = () =>
  useRequest<VectorModelConfig, CreateVectorModelData>(
    {
      url: NodeIPCServerUrl.AIKnowledgeVectorModelCreate,
      method: 'post',
    },
    { manual: true },
  );

// info 编辑向量模型配置
export const useAIKnowledgeVectorModelEdit = () =>
  useRequest<void, UpdateVectorModelData>(
    {
      url: NodeIPCServerUrl.AIKnowledgeVectorModelEdit,
      method: 'post',
    },
    { manual: true },
  );

// info 删除向量模型配置
export const useAIKnowledgeVectorModelDel = () =>
  useRequest<void, { id: number }>(
    {
      url: NodeIPCServerUrl.AIKnowledgeVectorModelDel,
      method: 'post',
    },
    { manual: true },
  );

// info 连通性测试
export const useAIKnowledgeVectorModelTest = () =>
  useRequest<VectorModelTestResult, VectorModelTestRequest>(
    {
      url: NodeIPCServerUrl.AIKnowledgeVectorModelTest,
      method: 'post',
    },
    { manual: true },
  );