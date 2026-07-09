import { getAIKKRecordingSessionService } from '../../../../aiKK';
import type { LogicFuncProps } from '../../../router';
import type {
  AIKKApiResponse,
  AIKKRecordingSessionAcquireRequest,
  AIKKRecordingSessionSnapshot,
} from '../../../../aiKK';

/** 录音会话申请请求类型 */
type RecordingSessionAcquireProps = LogicFuncProps<
  AIKKApiResponse<AIKKRecordingSessionSnapshot>,
  AIKKRecordingSessionAcquireRequest
>;

/** 申请 aiKK 录音会话 */
export default async function (
  requestData: RecordingSessionAcquireProps,
): Promise<AIKKApiResponse<AIKKRecordingSessionSnapshot>> {
  try {
    const data = getAIKKRecordingSessionService().acquire(
      requestData.requestBody.body,
    );
    if (data.lastError) {
      return { success: false, data, error: data.lastError };
    }
    return { success: true, data };
  } catch (error) {
    const data = getAIKKRecordingSessionService().getStatus();
    const errorMessage = error instanceof Error ? error.message : String(error);
    return { success: false, data, error: errorMessage };
  }
}
