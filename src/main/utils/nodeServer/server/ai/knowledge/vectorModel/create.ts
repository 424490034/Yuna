// info 创建向量模型配置
import { LogicFuncProps } from '../../../../router';
import { VectorModelStore, CreateVectorModelData, VectorModelConfig } from '../../../../store/ai/vectorModel';

type VectorModelCreateProps = LogicFuncProps<VectorModelConfig, CreateVectorModelData>;

// info 创建向量模型配置
export default async function (requestData: VectorModelCreateProps) {
  const {
    requestBody: { body },
  } = requestData;

  const result = await VectorModelStore.createModel(body);

  return result;
}