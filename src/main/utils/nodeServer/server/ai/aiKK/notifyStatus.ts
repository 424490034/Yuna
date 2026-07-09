import { getAIKKNotificationBridgeService } from '../../../../aiKK';
import type { LogicFuncProps } from '../../../router';
import type { AIKKApiResponse, AIKKNotifyStatusResponse } from '../../../../aiKK';

/** 通知桥状态请求类型 */
type NotifyStatusProps = LogicFuncProps<
  AIKKApiResponse<AIKKNotifyStatusResponse>,
  void
>;

/** 获取 aiKK 通知桥状态 */
export default async function (
  _requestData: NotifyStatusProps,
): Promise<AIKKApiResponse<AIKKNotifyStatusResponse>> {
  try {
    const data = getAIKKNotificationBridgeService().getStatus();
    return { success: true, data };
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : String(error);
    return {
      success: false,
      data: {
        lastMessageType: null,
        lastMessageTime: null,
        error: errorMessage,
      },
      error: errorMessage,
    };
  }
}
