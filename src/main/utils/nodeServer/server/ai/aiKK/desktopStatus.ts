import { getAIKKDesktopWindowService } from '../../../../aiKK';
import type { LogicFuncProps } from '../../../router';
import type { AIKKDesktopStatusResponse } from '../../../../aiKK';

/** 桌面窗口状态请求类型 */
type DesktopStatusProps = LogicFuncProps<AIKKDesktopStatusResponse, void>;

/** 获取 KK 桌面窗口状态 */
export default async function (
  _requestData: DesktopStatusProps,
): Promise<AIKKDesktopStatusResponse> {
  try {
    const data = getAIKKDesktopWindowService().getStatus();
    return { success: true, data };
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : String(error);
    const data = getAIKKDesktopWindowService().setError(errorMessage);
    return { success: false, data, error: errorMessage };
  }
}
