// info 编辑向量模型配置
import { LogicFuncProps } from '../../../../router';
import { VectorModelStore, UpdateVectorModelData } from '../../../../store/ai/vectorModel';

type VectorModelEditProps = LogicFuncProps<void, UpdateVectorModelData>;

// info 编辑向量模型配置
export default async function (requestData: VectorModelEditProps) {
  const {
    requestBody: { body },
  } = requestData;

  await VectorModelStore.updateModel(body);
}