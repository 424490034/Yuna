import { listImageGenerationProvidersFromRuntime } from '../../../../openclaw/utils/openclaw-image-generation';
import type { LogicFuncProps } from '../../../router';

/** 获取图片生成 Provider 列表 */
export default async function (_props: LogicFuncProps<Record<string, unknown>, unknown>) {
  try {
    const data = await listImageGenerationProvidersFromRuntime();
    return { success: true, data };
  } catch (error) {
    return { success: false, error: '读取图片生成 Provider 失败', detail: String(error), data: [] };
  }
}
