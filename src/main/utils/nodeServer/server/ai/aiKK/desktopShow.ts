import { getAIKKDesktopWindowService } from '../../../../aiKK';
import type { LogicFuncProps } from '../../../router';
import type { AIKKDesktopStatusResponse } from '../../../../aiKK';

/** 桌面窗口显示请求类型 */
type DesktopShowProps = LogicFuncProps<AIKKDesktopStatusResponse, void>;

/** 显示 KK 桌面窗口 */
export default async function (
  _requestData: DesktopShowProps,
): Promise<AIKKDesktopStatusResponse> {
  try {
    const data = getAIKKDesktopWindowService().show();
    return data.error ? { success: false, data, error: data.error } : { success: true, data };
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : String(error);
    const data = getAIKKDesktopWindowService().setError(errorMessage);
    return { success: false, data, error: errorMessage };
  }
}
