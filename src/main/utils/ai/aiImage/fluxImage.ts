import { AIControlModel } from '../../nodeServer/store/ai/control';
import { aiLogger } from '../../logger';

export interface FluxGenerateOptions {
  prompt: string;
  input_image?: string;
  input_image_2?: string;
  input_image_3?: string;
  input_image_4?: string;
  input_image_5?: string;
  input_image_6?: string;
  input_image_7?: string;
  input_image_8?: string;
  width?: number;
  height?: number;
  steps?: number;
  guidance_scale?: number;
  seed?: number;
  model?: string; // 'flux-pro', 'flux-schnell', 'flux-dev'
}

export class FluxImageAgent {
  private static instance: FluxImageAgent;

  private constructor() {}

  public static getInstance(): FluxImageAgent {
    if (!FluxImageAgent.instance) {
      FluxImageAgent.instance = new FluxImageAgent();
    }
    return FluxImageAgent.instance;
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
      'Content-Type': 'application/json',
      ...options.headers,
    };

    aiLogger.info(`[FluxImageAgent] Request: ${url}`);

    try {
      const response = await fetch(url, {
        ...options,
        headers,
      });

      if (!response.ok) {
        const errorText = await response.text();
        // 附加上游 HTTP 状态码，便于 nodeServer router 按 err.statusCode 返回对应状态码，
        // 避免无效任务/鉴权失败等被统一包装成裸 500
        const error = new Error(
          `Flux API Error: ${response.status} ${response.statusText} - ${errorText}`,
        ) as Error & { statusCode?: number };
        error.statusCode = response.status;
        throw error;
      }

      const data = await response.json();
      return data;
    } catch (error) {
      aiLogger.error('[FluxImageAgent] Error:', error);
      throw error;
    }
  }

  /**
   * 生成图像 (Official Flux API)
   * POST /flux/v1/{model}
   */
  public async generateImage(options: FluxGenerateOptions) {
    const model = options.model || 'bfl-flux-2-flex';
    return this.request(`/flux/v1/${model}`, {
      method: 'POST',
      body: JSON.stringify(options),
    });
  }

  /**
   * 查询任务
   * GET /flux/v1/get_result?id={id}
   */
  public async getTask(taskId: string) {
    return this.request(`/flux/v1/get_result?id=${taskId}`, {
      method: 'GET',
    });
  }
}
