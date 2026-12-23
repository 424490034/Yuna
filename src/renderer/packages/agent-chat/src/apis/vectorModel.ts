// info 在线向量模型管理 API
import { useRequest } from '../vendor/renderer/packages/ide/src/hooks/useRequest';
import { NodeIPCServerUrl } from '../vendor/renderer/packages/ide/src/consts/request';
import type {
  CreateVectorModelData,
  UpdateVectorModelData,
  VectorModelConfig,
  VectorModelTestRequest,
  VectorModelTestResult,
} from './knowledgeTypes';

export type {
  CreateVectorModelData,
  UpdateVectorModelData,
  VectorModelConfig,
  VectorModelTestRequest,
  VectorModelTestResult,
} from './knowledgeTypes';

/** 向量模型列表 */
export const useVectorModelList = () =>
  useRequest<VectorModelConfig[], void>(
    { url: NodeIPCServerUrl.AIKnowledgeVectorModelList, method: 'post' },
    { manual: true },
  );

/** 创建向量模型 */
export const useVectorModelCreate = () =>
  useRequest<VectorModelConfig, CreateVectorModelData>(
    { url: NodeIPCServerUrl.AIKnowledgeVectorModelCreate, method: 'post' },
    { manual: true },
  );

/** 编辑向量模型 */
export const useVectorModelEdit = () =>
  useRequest<void, UpdateVectorModelData>(
    { url: NodeIPCServerUrl.AIKnowledgeVectorModelEdit, method: 'post' },
    { manual: true },
  );

/** 删除向量模型 */
export const useVectorModelDelete = () =>
  useRequest<void, { id: number }>(
    { url: NodeIPCServerUrl.AIKnowledgeVectorModelDel, method: 'post' },
    { manual: true },
  );

/** 向量模型连通性测试 */
export const useVectorModelTest = () =>
  useRequest<VectorModelTestResult, VectorModelTestRequest>(
    { url: NodeIPCServerUrl.AIKnowledgeVectorModelTest, method: 'post' },
    { manual: true },
  );
