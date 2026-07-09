import { getAIKKRuntimeEventStore } from '../../../../aiKK';
import type { LogicFuncProps } from '../../../router';
import type {
  AIKKApiResponse,
  AIKKRecentEventsRequest,
  AIKKRuntimeEvent,
} from '../../../../aiKK';

/** 最近事件请求类型 */
type EventsRecentProps = LogicFuncProps<
  AIKKApiResponse<AIKKRuntimeEvent[]>,
  AIKKRecentEventsRequest
>;

/** 获取 aiKK 最近运行事件 */
export default async function (
  requestData: EventsRecentProps,
): Promise<AIKKApiResponse<AIKKRuntimeEvent[]>> {
  try {
    const data = getAIKKRuntimeEventStore().getRecentEvents(
      requestData.requestBody.body?.limit,
    );
    return { success: true, data };
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : String(error);
    return { success: false, data: [], error: errorMessage };
  }
}
