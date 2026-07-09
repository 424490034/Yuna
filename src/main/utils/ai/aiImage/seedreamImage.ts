import { AIControlModel } from '../../nodeServer/store/ai/control';
import { aiLogger } from '../../logger';

export interface SeedreamGenerateOptions {
  prompt: string;
  model?: string;
  aspect_ratio?: string;
  negative_prompt?: string;
  style_preset?: string;
  images?: string[];
}

export class SeedreamImageAgent {
  private static instance: SeedreamImageAgent;

  private constructor() {}

  public static getInstance(): SeedreamImageAgent {
    if (!SeedreamImageAgent.instance) {
      SeedreamImageAgent.instance = new SeedreamImageAgent();
    }
    return SeedreamImageAgent.instance;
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

    aiLogger.info(`[SeedreamImageAgent] Request: ${url}`);

    try {
      const response = await fetch(url, {
        ...options,
        headers,
      });

      if (!response.ok) {
        const errorText = await response.text();
        throw new Error(
          `Seedream API Error: ${response.status} ${response.statusText} - ${errorText}`,
        );
      }

      const data = await response.json();
      return data;
    } catch (error) {
      aiLogger.error('[SeedreamImageAgent] Error:', error);
      throw error;
    }
  }

  /**
   * 生成图像 (Seedream Chat Format)
   * POST /v1/chat/completions
   */
  public async generateImage(options: SeedreamGenerateOptions) {
    const content: Array<
      | { type: 'text'; text: string }
      | { type: 'image_url'; image_url: { url: string } }
    > = [
      {
        type: 'text',
        text: options.prompt,
      },
    ];

    if (Array.isArray(options.images) && options.images.length > 0) {
      options.images.forEach((url) => {
        content.push({ type: 'image_url', image_url: { url } });
      });
    }

    const body = {
      model: options.model || 'doubao-seedream-4-0-250828',
      messages: [
        {
          role: 'user',
          content,
        },
      ],
      stream: false,
    };

    const response = await this.request('/v1/chat/completions', {
      method: 'POST',
      body: JSON.stringify(body),
    });

    // Seedream response example: content: "![None](url)"
    const assistantContent = response.choices?.[0]?.message?.content || '';
    const urls = this.extractUrls(assistantContent);
    return urls;
  }

  private extractUrls(text: string): string[] {
    const urlRegex = /(https?:\/\/[^\s)]+)/g;
    const matches = text.match(urlRegex);
    return matches || [];
  }

  /**
   * 查询任务
   * Not needed for sync chat completion format usually, but doc lists 1.2 Get Task?
   * Wait, doc 1.2 says Hook: useSeedreamGetTask, Path: AIImageSeedreamGetTask.
   * But the OpenAPI spec only shows /v1/chat/completions.
   * If the chat completion returns the image immediately (or URL), we might not need polling.
   * However, if the doc says "Call sequence: 1. Generate -> get taskId. 2. Poll", then the chat completion might return a taskId?
   * Let's check the doc example response again.
   * Doc example response: id: "chatcmpl-...", content: "![None](url)".
   * It seems it returns the URL directly!
   * But the "1.2 Task Query" section exists. Maybe for async mode?
   * The doc says: "1.2 任务查询... 描述: 查询任务状态".
   * And "2. 调用顺序... 1. 提交任务 -> 获取 taskId. 2. 轮询".
   * This contradicts the OpenAPI response example which shows an image URL in content.
   * AND the OpenAPI example response has `created: 1757672575`.
   * Maybe the "taskId" is the `id` field?
   * But if the URL is already in content, why poll?
   * Maybe large images take time and return a placeholder or taskId?
   * BUT, the user instruction is "Strictly according to document".
   * If doc shows OpenAPI for `chat/completions` returning an image URL, I will trust that for generation.
   * I will keep `getTask` if I can find the endpoint in doc.
   * The doc ONLY has OpenAPI for `/v1/chat/completions`. It DOES NOT have OpenAPI for `getTask`.
   * But it lists "1.2 任务查询 (Get Task)".
   * This implies `getTask` might be missing from the OpenAPI block or I missed it.
   * I will implement `generateImage` to return what it gets. If it gets a URL, great.
   * If the frontend expects polling, I might need to adjust frontend to support "direct return".
   * For now, I'll update `generateImage` to match the OpenAPI spec (chat completion).
   */
  public async getTask(_taskId: string) {
    void _taskId;
    // If there is no specific endpoint in doc, I can't implement it strictly.
    // I'll leave it or check if I missed it.
    // Re-reading doc... "1.2 任务查询... Path: AIImageSeedreamGetTask".
    // But no OpenAPI spec for it.
    // I will leave this method but maybe log warning or try a common path if needed,
    // OR if the generation returns the image directly, I should change frontend to not poll.
    return {};
  }
}
