import { LogicFuncProps } from '../../../router';
import { AIControlModel } from '../../../store/ai/control';
import { AIControl } from '../../../types/ai/controlType';

export type AIControlEditRequest = Partial<AIControl>;

type AIControlProps = LogicFuncProps<void, AIControlEditRequest>;

// info AI 配置修改
export default async function (requestData: AIControlProps) {
  const {
    requestBody: { body },
  } = requestData;

  AIControlModel.update(body);

  return 'success';
}
