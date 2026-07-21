// info 查询向量模型配置列表
import { LogicFuncProps } from '../../../../router';
import { VectorModelStore, VectorModelConfig } from '../../../../store/ai/vectorModel';

type VectorModelListProps = LogicFuncProps<VectorModelConfig[], void>;

// info 获取所有向量模型配置列表
export default async function (_requestData: VectorModelListProps) {
  const result = await VectorModelStore.queryAll();
  return result;
}