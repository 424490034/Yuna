import { getAIKKRecordingSessionService } from '../../../../aiKK';
import type { LogicFuncProps } from '../../../router';
import type {
  AIKKApiResponse,
  AIKKRecordingSessionReleaseRequest,
  AIKKRecordingSessionSnapshot,
} from '../../../../aiKK';

/** 录音会话释放请求类型 */
type RecordingSessionReleaseProps = LogicFuncProps<
  AIKKApiResponse<AIKKRecordingSessionSnapshot>,
  AIKKRecordingSessionReleaseRequest
>;

/** 释放 aiKK 录音会话 */
export default async function (
  requestData: RecordingSessionReleaseProps,
): Promise<AIKKApiResponse<AIKKRecordingSessionSnapshot>> {
  try {
    const data = getAIKKRecordingSessionService().release(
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
