import { LogicFuncProps } from '../../../router';
import { ModelSwitchService } from './services/modelService';
import type { ModelInfo } from '../../../types/ai/aikkTypes';

/** 模型列表结果 */
interface ModelListResult {
  /** 是否成功 */
  success: boolean;
  /** 模型列表 */
  models: ModelInfo[];
  /** 错误信息 */
  error: string | null;
}

/** 获取模型列表请求类型 */
type ModelListProps = LogicFuncProps<ModelListResult, void>;

/** 获取可用模型列表 */
export default async function (
  _requestData: ModelListProps,
): Promise<ModelListResult> {
  /** 获取 ModelSwitchService 单例 */
  const service = ModelSwitchService.getInstance();
  /** 调用 list 获取模型列表 */
  return service.list();
}
