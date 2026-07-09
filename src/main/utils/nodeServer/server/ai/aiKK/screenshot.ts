import { LogicFuncProps } from '../../../router';
import { ScreenshotService } from './services/screenshotService';
import type { ScreenshotResult } from '../../../types/ai/aikkTypes';

/** 截图请求参数 */
interface ScreenshotRequest {
  /** 截图原因标识 */
  reason?: string;
}

/** 截图请求类型 */
type ScreenshotProps = LogicFuncProps<ScreenshotResult, ScreenshotRequest>;

/** 执行屏幕截图 */
export default async function (
  requestData: ScreenshotProps,
): Promise<ScreenshotResult> {
  /** 解构请求体 */
  const { requestBody: { body } } = requestData;
  /** 获取 ScreenshotService 单例 */
  const service = ScreenshotService.getInstance();
  /** 调用 capture 执行截图 */
  return service.capture(body.reason || 'manual');
}
