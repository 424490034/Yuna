import { AIControlModel } from '../../nodeServer/store/ai/control';
import { aiLogger } from '../../logger';

export interface KlingGenerateOptions {
  prompt: string;
  model_name?: string; // 'kling-v1', 'kling-v1-pro'
  aspect_ratio?: string;
  negative_prompt?: string;
  image_url?: string;
}

export class KlingVideoAgent {
  private static instance: KlingVideoAgent;

  private constructor() {}

  public static getInstance(): KlingVideoAgent {
    if (!KlingVideoAgent.instance) {
      KlingVideoAgent.instance = new KlingVideoAgent();
    }
    return KlingVideoAgent.instance;
  }

  private getConfig() {
    const config = AIControlModel.query();
    const baseUrl = config.aiUrl.replace(/\/+$/, '');
    return {
      baseUrl,
      apiKey: config.apiKey,
    };
  }

  private async request(path: string, options: RequestInit = {}) {
    const { baseUrl, apiKey } = this.getConfig();
    const url = `${baseUrl}${path}`;

    const headers = {
      Authorization: `Bearer ${apiKey}`,
      Accept: 'application/json',
      'Content-Type': 'application/json',
      ...options.headers,
    };

    aiLogger.info(`[KlingVideoAgent] Request: ${url}`);

    try {
      const response = await fetch(url, {
        ...options,
        headers,
      });

      const contentType = response.headers.get('content-type') ?? '';
      const responseText = await response.text();

      if (!response.ok) {
        throw new Error(
          `Kling API Error: ${response.status} ${response.statusText} - ${responseText}`,
        );
      }

      const trimmed = responseText.trim();
      const looksLikeJson =
        contentType.includes('application/json') ||
        contentType.includes('+json') ||
        trimmed.startsWith('{') ||
        trimmed.startsWith('[');

      if (!looksLikeJson) {
        const snippet = responseText.substring(0, 500);
        throw new Error(
          `Kling API 返回非 JSON 响应 (content-type: ${contentType || 'unknown'})，可能是鉴权失败/被重定向/网关拦截。响应片段: ${snippet}`,
        );
      }

      try {
        return JSON.parse(responseText) as unknown;
      } catch (parseError) {
        const snippet = responseText.substring(0, 500);
        const parseErrorMessage =
          parseError instanceof Error ? parseError.message : String(parseError);
        throw new Error(
          `Kling API JSON 解析失败 (content-type: ${contentType || 'unknown'})。解析错误: ${parseErrorMessage}。响应片段: ${snippet}`,
        );
      }
    } catch (error) {
      aiLogger.error('[KlingVideoAgent] Error:', error);
      throw error;
    }
  }

  /**
   * 文生视频 (Kling Official)
   * POST /kling/v1/videos/text2video
   */
  public async text2video(options: KlingGenerateOptions) {
    return this.request('/kling/v1/videos/text2video', {
      method: 'POST',
      body: JSON.stringify(options),
    });
  }

  /**
   * 图生视频 (Kling Official)
   * POST /kling/v1/videos/image2video
   */
  public async image2video(options: KlingGenerateOptions) {
    return this.request('/kling/v1/videos/image2video', {
      method: 'POST',
      body: JSON.stringify(options),
    });
  }

  /**
   * 查询任务
   * GET /kling/v1/{action}/{action2}/{task_id}
   */
  public async getTask(taskId: string) {
    const candidates = [
      `/kling/v1/videos/text2video/${taskId}`,
      `/kling/v1/videos/image2video/${taskId}`,
      `/kling/v1/videos/${taskId}`,
    ];

    const errors: string[] = [];
    for (const path of candidates) {
      try {
        return await this.request(path, { method: 'GET' });
      } catch (e) {
        errors.push(e instanceof Error ? e.message : String(e));
      }
    }

    throw new Error(
      `Kling 任务查询失败，已尝试多个路径。错误信息: ${errors.join(' | ')}`,
    );
  }
}
