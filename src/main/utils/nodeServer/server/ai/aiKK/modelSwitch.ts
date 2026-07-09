import { LogicFuncProps } from '../../../router';
import { ModelSwitchService } from './services/modelService';
import type { ModelSwitchResult } from '../../../types/ai/aikkTypes';

/** 切换模型请求参数 */
interface ModelSwitchRequest {
  /** 目标模型ID */
  modelId: string;
}

/** 切换模型请求类型 */
type ModelSwitchProps = LogicFuncProps<ModelSwitchResult, ModelSwitchRequest>;

/** 切换到指定模型 */
export default async function (
  requestData: ModelSwitchProps,
): Promise<ModelSwitchResult> {
  /** 解构请求体 */
  const { requestBody: { body } } = requestData;
  /** 获取 ModelSwitchService 单例 */
  const service = ModelSwitchService.getInstance();
  /** 调用 switchTo 切换模型 */
  return service.switchTo(body.modelId);
}
