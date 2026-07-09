import { getAIKKDesktopWindowService } from '../../../../aiKK';
import type { LogicFuncProps } from '../../../router';
import type { AIKKDesktopStatusResponse } from '../../../../aiKK';

/** 桌面窗口打开请求类型 */
type DesktopOpenProps = LogicFuncProps<AIKKDesktopStatusResponse, void>;

/** 打开 KK 桌面窗口 */
export default async function (
  _requestData: DesktopOpenProps,
): Promise<AIKKDesktopStatusResponse> {
  try {
    const data = getAIKKDesktopWindowService().open();
    return data.error ? { success: false, data, error: data.error } : { success: true, data };
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : String(error);
    const data = getAIKKDesktopWindowService().setError(errorMessage);
    return { success: false, data, error: errorMessage };
  }
}
