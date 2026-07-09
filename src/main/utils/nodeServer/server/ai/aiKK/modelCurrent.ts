import { LogicFuncProps } from '../../../router';
import { ModelSwitchService } from './services/modelService';
import type { ModelSwitchResult } from '../../../types/ai/aikkTypes';

/** 获取当前模型请求类型 */
type ModelCurrentProps = LogicFuncProps<ModelSwitchResult, void>;

/** 获取当前模型信息 */
export default async function (
  _requestData: ModelCurrentProps,
): Promise<ModelSwitchResult> {
  /** 获取 ModelSwitchService 单例 */
  const service = ModelSwitchService.getInstance();
  /** 返回当前模型信息 */
  return service.getCurrent();
}
