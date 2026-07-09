import { applyOpenAiImageRelaySettings } from '../../../../openclaw/utils/openclaw-image-generation';
import type { LogicFuncProps } from '../../../router';

/** 保存图片生成配置请求 */
type SaveImageGenerationConfigRequest = {
  /** 是否启用图片生成 */
  enabled?: boolean;
  /** OpenAI 兼容接口地址 */
  baseURL?: string;
  /** OpenAI 兼容接口地址 */
  baseUrl?: string;
  /** 图片生成模型 */
  model?: string;
  /** 图片生成 API Key */
  apiKey?: string;
};

/** 判断 URL 是否合法 */
function isValidUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === 'http:' || url.protocol === 'https:';
  } catch {
    return false;
  }
}

/** 保存图片生成配置 */
export default async function ({
  requestBody,
}: LogicFuncProps<Record<string, unknown>, SaveImageGenerationConfigRequest>) {
  try {
    const body = requestBody.body ?? {};
    const enabled = body.enabled === true;
    const baseUrl = (body.baseURL ?? body.baseUrl ?? '').trim();
    const model = (body.model ?? '').trim();
    const apiKey = body.apiKey?.trim();

    if (enabled && !baseUrl) {
      return { success: false, error: '图片生成接口地址不能为空' };
    }
    if (enabled && !isValidUrl(baseUrl)) {
      return { success: false, error: '图片生成接口地址不合法' };
    }
    const data = await applyOpenAiImageRelaySettings({
      enabled,
      baseUrl,
      model: model || undefined,
      apiKey,
    });

    return {
      success: true,
      data,
      apiKeyConfigured: data.openAiRelay.apiKeyConfigured,
      restartRequired: true,
    };
  } catch (error) {
    return { success: false, error: '保存图片生成配置失败', detail: String(error) };
  }
}
