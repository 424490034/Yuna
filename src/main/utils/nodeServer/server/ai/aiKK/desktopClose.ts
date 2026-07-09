import { getAIKKDesktopWindowService } from '../../../../aiKK';
import type { LogicFuncProps } from '../../../router';
import type { AIKKDesktopStatusResponse } from '../../../../aiKK';

/** 桌面窗口关闭请求类型 */
type DesktopCloseProps = LogicFuncProps<AIKKDesktopStatusResponse, void>;

/** 关闭 KK 桌面窗口 */
export default async function (
  _requestData: DesktopCloseProps,
): Promise<AIKKDesktopStatusResponse> {
  try {
    const data = getAIKKDesktopWindowService().close();
    return data.error ? { success: false, data, error: data.error } : { success: true, data };
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : String(error);
    const data = getAIKKDesktopWindowService().setError(errorMessage);
    return { success: false, data, error: errorMessage };
  }
}
