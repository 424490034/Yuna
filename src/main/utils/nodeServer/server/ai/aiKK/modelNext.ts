import { LogicFuncProps } from '../../../router';
import { ModelSwitchService } from './services/modelService';
import type { ModelSwitchResult } from '../../../types/ai/aikkTypes';

/** 切换到下一个模型请求类型 */
type ModelNextProps = LogicFuncProps<ModelSwitchResult, void>;

/** 切换到下一个模型 */
export default async function (
  _requestData: ModelNextProps,
): Promise<ModelSwitchResult> {
  /** 获取 ModelSwitchService 单例 */
  const service = ModelSwitchService.getInstance();
  /** 调用 next 切换到下一个模型 */
  return service.next();
}
