import { AIControlModel } from '../../nodeServer/store/ai/control';
import { aiLogger } from '../../logger';

export interface MJImagineOptions {
  prompt: string;
  base64Array?: string[];
  notifyHook?: string;
  state?: string;
}

export interface MJActionOptions {
  taskId: string;
  customId: string;
  notifyHook?: string;
}

export class MidjourneyImageAgent {
  private static instance: MidjourneyImageAgent;

  private constructor() {}

  public static getInstance(): MidjourneyImageAgent {
    if (!MidjourneyImageAgent.instance) {
      MidjourneyImageAgent.instance = new MidjourneyImageAgent();
    }
    return MidjourneyImageAgent.instance;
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
      'mj-api-secret': apiKey, // MJ Proxy usually uses mj-api-secret or Authorization
      // Fallback to Authorization if needed, or both
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
      ...options.headers,
    };

    aiLogger.info(`[MidjourneyImageAgent] Request: ${url}`);

    try {
      const response = await fetch(url, {
        ...options,
        headers,
      });

      if (!response.ok) {
        const errorText = await response.text();
        throw new Error(
          `MJ API Error: ${response.status} ${response.statusText} - ${errorText}`,
        );
      }

      const data = await response.json();
      return data;
    } catch (error) {
      aiLogger.error('[MidjourneyImageAgent] Error:', error);
      throw error;
    }
  }

  /**
   * 提交 Imagine 任务
   * POST /mj/submit/imagine
   */
  public async imagine(options: MJImagineOptions) {
    return this.request('/mj/submit/imagine', {
      method: 'POST',
      body: JSON.stringify(options),
    });
  }

  /**
   * 提交 Blend 任务
   * POST /mj/submit/blend
   */
  public async blend(base64Array: string[], dimensions?: string) {
    return this.request('/mj/submit/blend', {
      method: 'POST',
      body: JSON.stringify({
        base64Array,
        dimensions: dimensions || 'SQUARE',
      }),
    });
  }

  public async describe(base64: string) {
    return this.request('/mj/submit/describe', {
      method: 'POST',
      body: JSON.stringify({ base64 }),
    });
  }

  /**
   * 提交 SwapFace 任务
   * POST /mj/insight-face/swap
   */
  public async swapFace(sourceBase64: string, targetBase64: string) {
    return this.request('/mj/insight-face/swap', {
      method: 'POST',
      body: JSON.stringify({
        sourceBase64,
        targetBase64,
      }),
    });
  }

  /**
   * 提交 Action 任务 (U/V/Zoom/Pan)
   * POST /mj/submit/action
   * Note: Not explicitly in OpenAPI list but mentioned in doc text 1.2
   * and common in MJ Proxy.
   */
  public async action(options: MJActionOptions) {
    return this.request('/mj/submit/action', {
      method: 'POST',
      body: JSON.stringify(options),
    });
  }

  /**
   * 查询任务
   * GET /mj/task/{id}/fetch
   */
  public async fetchTask(taskId: string) {
    return this.request(`/mj/task/${taskId}/fetch`, {
      method: 'GET',
    });
  }

  /**
   * 根据id列表查询多个任务
   * POST /mj/task/list-by-condition
   */
  public async listTasks(ids: string[]) {
    return this.request('/mj/task/list-by-condition', {
      method: 'POST',
      body: JSON.stringify({ ids }),
    });
  }
}
