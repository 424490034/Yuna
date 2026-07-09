import { getAIKKDesktopWindowService } from '../../../../aiKK';
import type { LogicFuncProps } from '../../../router';
import type {
  AIKKDesktopBoundsSetRequest,
  AIKKDesktopStatusResponse,
} from '../../../../aiKK';

/** 桌面窗口边界设置请求类型 */
type DesktopBoundsSetProps = LogicFuncProps<
  AIKKDesktopStatusResponse,
  AIKKDesktopBoundsSetRequest
>;

/** 设置 KK 桌面窗口边界 */
export default async function (
  requestData: DesktopBoundsSetProps,
): Promise<AIKKDesktopStatusResponse> {
  try {
    const data = getAIKKDesktopWindowService().setBounds(
      requestData.requestBody.body.bounds,
    );
    return data.error ? { success: false, data, error: data.error } : { success: true, data };
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : String(error);
    const data = getAIKKDesktopWindowService().setError(errorMessage);
    return { success: false, data, error: errorMessage };
  }
}
