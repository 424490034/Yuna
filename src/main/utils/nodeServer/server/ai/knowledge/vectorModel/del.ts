// info 删除向量模型配置
import { LogicFuncProps } from '../../../../router';
import { VectorModelStore } from '../../../../store/ai/vectorModel';

type VectorModelDelProps = LogicFuncProps<void, { id: number }>;

// info 删除向量模型配置
export default async function (requestData: VectorModelDelProps) {
  const {
    requestBody: {
      body: { id },
    },
  } = requestData;

  await VectorModelStore.deleteModel(id);
}