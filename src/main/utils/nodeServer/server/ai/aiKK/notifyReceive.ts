import { getAIKKNotificationBridgeService } from '../../../../aiKK';
import type { LogicFuncProps } from '../../../router';
import type {
  AIKKApiResponse,
  AIKKNotifyReceiveRequest,
  AIKKNotifyReceiveResult,
} from '../../../../aiKK';

/** 通知接收请求类型 */
type NotifyReceiveProps = LogicFuncProps<
  AIKKApiResponse<AIKKNotifyReceiveResult>,
  AIKKNotifyReceiveRequest
>;

/** 接收 aiKK 通知 */
export default async function (
  requestData: NotifyReceiveProps,
): Promise<AIKKApiResponse<AIKKNotifyReceiveResult>> {
  try {
    const data = getAIKKNotificationBridgeService().receive(
      requestData.requestBody.body,
    );
    return { success: true, data };
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : String(error);
    return {
      success: false,
      data: {
        accepted: false,
        requestId: null,
        type: null,
        receivedAt: null,
      },
      error: errorMessage,
    };
  }
}
