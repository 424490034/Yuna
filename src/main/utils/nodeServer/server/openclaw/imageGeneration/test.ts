import { runImageGenerationTest } from '../../../../openclaw/utils/openclaw-image-generation';
import type { LogicFuncProps } from '../../../router';

/** 图片生成测试请求 */
interface ImageGenerationTestRequest {
  /** Agent ID */
  agentId?: string;
  /** 测试提示词 */
  prompt?: string;
  /** 模型引用 */
  model?: string;
}

/** 执行图片生成测试 */
export default async function ({
  requestBody,
}: LogicFuncProps<Record<string, unknown>, ImageGenerationTestRequest>) {
  try {
    const body = requestBody.body ?? {};
    const data = await runImageGenerationTest({
      agentId: body.agentId,
      prompt: body.prompt,
      model: body.model,
    });
    return { success: data.success, data, error: data.error };
  } catch (error) {
    return { success: false, error: '图片生成测试失败', detail: String(error) };
  }
}
