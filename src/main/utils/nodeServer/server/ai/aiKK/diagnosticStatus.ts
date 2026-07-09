import { getAIKKDiagnosticService } from '../../../../aiKK';
import type { LogicFuncProps } from '../../../router';
import type { AIKKApiResponse, AIKKDiagnosticSnapshot } from '../../../../aiKK';

/** 诊断状态请求类型 */
type DiagnosticStatusProps = LogicFuncProps<AIKKApiResponse<AIKKDiagnosticSnapshot>, void>;

/** 获取 aiKK 诊断状态 */
export default async function (
  _requestData: DiagnosticStatusProps,
): Promise<AIKKApiResponse<AIKKDiagnosticSnapshot>> {
  try {
    const data = await getAIKKDiagnosticService().getStatus();
    return { success: true, data };
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : String(error);
    const data = getAIKKDiagnosticService().getFallbackStatus(errorMessage);
    return { success: false, data, error: errorMessage };
  }
}
