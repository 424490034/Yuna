import { AIControlModel } from '../../nodeServer/store/ai/control';
import { aiLogger } from '../../logger';

export interface VeoGenerateOptions {
  model: string;
  prompt: string;
  seconds?: string; // '8'
  input_reference?: string | string[]; // binary or string URL, support multiple
  size?: string; // '1280x720' | '720x1280'
  watermark?: boolean;
}

export class VeoVideoAgent {
  private static instance: VeoVideoAgent;

  private constructor() {}

  public static getInstance(): VeoVideoAgent {
    if (!VeoVideoAgent.instance) {
      VeoVideoAgent.instance = new VeoVideoAgent();
    }
    return VeoVideoAgent.instance;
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
      ...options.headers,
    };

    aiLogger.info(`[VeoVideoAgent] Request: ${url}`);

    try {
      const response = await fetch(url, {
        ...options,
        headers,
      });

      if (!response.ok) {
        const errorText = await response.text();
        throw new Error(
          `Veo API Error: ${response.status} ${response.statusText} - ${errorText}`,
        );
      }

      const data = await response.json();
      return data;
    } catch (error) {
      aiLogger.error('[VeoVideoAgent] Error:', error);
      throw error;
    }
  }

  /**
   * 生成视频
   * POST /v1/videos
   */
  public async generateVideo(options: VeoGenerateOptions) {
    const formData = new FormData();
    formData.append('model', options.model);
    formData.append('prompt', options.prompt);
    if (options.seconds) formData.append('seconds', options.seconds);
    if (options.size) formData.append('size', options.size);
    if (options.watermark !== undefined)
      formData.append('watermark', String(options.watermark));

    if (options.input_reference) {
      if (Array.isArray(options.input_reference)) {
        options.input_reference.forEach((ref) =>
          formData.append('input_reference', ref),
        );
      } else {
        formData.append('input_reference', options.input_reference);
      }
    }

    return this.request('/v1/videos', {
      method: 'POST',
      body: formData,
      // fetch automatically sets Content-Type to multipart/form-data with boundary when body is FormData
    });
  }

  /**
   * 查询任务
   * GET /v1/videos/{id}
   */
  public async getTask(taskId: string) {
    return this.request(`/v1/videos/${taskId}`, {
      method: 'GET',
    });
  }
}
