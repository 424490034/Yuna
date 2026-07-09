import { getAIKKRecordingSessionService } from '../../../../aiKK';
import type { LogicFuncProps } from '../../../router';
import type { AIKKApiResponse, AIKKRecordingSessionSnapshot } from '../../../../aiKK';

/** 录音会话状态请求类型 */
type RecordingSessionStatusProps = LogicFuncProps<
  AIKKApiResponse<AIKKRecordingSessionSnapshot>,
  void
>;

/** 获取 aiKK 录音会话状态 */
export default async function (
  _requestData: RecordingSessionStatusProps,
): Promise<AIKKApiResponse<AIKKRecordingSessionSnapshot>> {
  try {
    const data = getAIKKRecordingSessionService().getStatus();
    return { success: true, data };
  } catch (error) {
    const data = getAIKKRecordingSessionService().getStatus();
    const errorMessage = error instanceof Error ? error.message : String(error);
    return { success: false, data, error: errorMessage };
  }
}
