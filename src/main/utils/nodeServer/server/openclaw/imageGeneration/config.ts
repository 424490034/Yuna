import { getImageGenerationSettingsSnapshot } from '../../../../openclaw/utils/openclaw-image-generation';
import type { LogicFuncProps } from '../../../router';

/** 获取图片生成配置 */
export default async function (_props: LogicFuncProps<Record<string, unknown>, unknown>) {
  try {
    const data = await getImageGenerationSettingsSnapshot();
    return { success: true, data };
  } catch (error) {
    return { success: false, error: '读取图片生成配置失败', detail: String(error) };
  }
}
