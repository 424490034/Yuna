// info 在线向量模型前端类型
/** 在线向量模型用途 */
export type VectorModelPurpose = 'embedding' | 'rerank' | 'both';

/** 在线向量模型协议 */
export type VectorModelProtocol = 'openai-compatible' | 'cohere' | 'custom';

/** 在线向量模型配置 */
export interface VectorModelConfig {
  id: number;
  name: string;
  provider: string;
  modelId: string;
  apiKey: string;
  baseUrl: string;
  protocol: VectorModelProtocol;
  dimensions: number;
  purpose: VectorModelPurpose;
  createdAt: number;
  updatedAt: number;
  lastTestAt?: number;
  lastTestStatus?: 'success' | 'failed';
}

/** 创建向量模型入参 */
export type CreateVectorModelData = Omit<
  VectorModelConfig,
  'id' | 'createdAt' | 'updatedAt'
>;

/** 更新向量模型入参 */
export type UpdateVectorModelData = Partial<
  Omit<VectorModelConfig, 'id' | 'createdAt' | 'updatedAt'>
> & { id: number };

/** 向量模型连通性测试请求 */
export interface VectorModelTestRequest {
  id: number;
  baseUrl: string;
  apiKey: string;
  modelId: string;
}

/** 向量模型连通性测试结果 */
export interface VectorModelTestResult {
  success: boolean;
  message: string;
}
