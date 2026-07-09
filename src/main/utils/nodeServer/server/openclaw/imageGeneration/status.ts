import { checkImageGenerationStatus } from '../../../../openclaw/utils/openclaw-image-generation';
import type { LogicFuncProps } from '../../../router';

/** 检查图片生成状态 */
export default async function (_props: LogicFuncProps<Record<string, unknown>, unknown>) {
  try {
    const data = await checkImageGenerationStatus();
    return { success: true, ...data };
  } catch (error) {
    return { success: false, available: false, reason: '检查图片生成状态失败', detail: String(error) };
  }
}
