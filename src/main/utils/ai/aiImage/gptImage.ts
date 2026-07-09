import { AIControlModel } from '../../nodeServer/store/ai/control';
import { aiLogger } from '../../logger';

export interface GenerateImageOptions {
  /** 模型名称：例如 'dall-e-3' */
  model?: string;
  /** 图片数量：1-10 (DALL-E 3 仅支持 1) */
  n?: number;
  /** 分辨率：'1920*1080' 等 */
  size?: string;
  /** 质量：'standard' | 'hd' */
  quality?: 'standard' | 'hd';
  /** 风格：'vivid' | 'natural' */
  style?: 'vivid' | 'natural';
}

export class GPTImageAgent {
  private static instance: GPTImageAgent;

  private constructor() {}

  public static getInstance(): GPTImageAgent {
    if (!GPTImageAgent.instance) {
      GPTImageAgent.instance = new GPTImageAgent();
    }
    return GPTImageAgent.instance;
  }

  private getConfig() {
    const config = AIControlModel.query();
    let baseUrl = config.aiUrl.replace(/\/+$/, '');

    if (!baseUrl.endsWith('/v1')) {
      baseUrl = `${baseUrl}/v1`;
    }

    return {
      baseUrl,
      apiKey: config.apiKey,
    };
  }

  /**
   * 生成图片 (Chat Format as per doc)
   * POST /v1/chat/completions
   * @param prompt 提示词
   * @param options 选项
   * @returns 生成的图片URL列表
   */
  public async generateImage(
    prompt: string,
    options: GenerateImageOptions = {},
    images?: string[],
  ): Promise<string[]> {
    const { baseUrl, apiKey } = this.getConfig();
    const config = AIControlModel.query();
    const url = `${baseUrl}/chat/completions`;

    // Doc says: use /v1/chat/completions for image generation with specific models
    // Message format: content: [{ type: 'text', text: ... }]
    // It seems we should just send text for generation if no input image.
    // Doc example: messages: [{ role: 'user', content: [{ text: '...', type: 'text' }] }]

    const content: Array<
      | { type: 'text'; text: string }
      | { type: 'image_url'; image_url: { url: string } }
    > = [
      {
        type: 'text',
        text: prompt,
      },
    ];

    if (Array.isArray(images) && images.length > 0) {
      images.forEach((url) => {
        content.push({ type: 'image_url', image_url: { url } });
      });
    }

    const body = {
      model: options.model || config.imageModelId || 'gpt-4o-image-vip',
      messages: [
        {
          role: 'user',
          content,
        },
      ],
      stream: false,
    };

    try {
      aiLogger.info(`[GPTImageAgent] Request: ${url}`);
      const response = await fetch(url, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(body),
      });

      if (!response.ok) {
        const errorText = await response.text();
        throw new Error(
          `Image Generation API Error: ${response.status} ${response.statusText} - ${errorText}`,
        );
      }

      const data = await response.json();

      // Parse response to find image URL
      // Doc doesn't explicitly show response structure for success image content,
      // but usually for chat completion image gen, it's in the content as markdown or just text URL.
      // Based on Seedream example which is also 'chat format': ![None](url)
      // We will try to extract URL from content.

      const content = data.choices?.[0]?.message?.content || '';
      const urls = this.extractUrls(content);

      if (urls.length > 0) {
        return urls;
      }

      // Fallback: check if it returns standard image format just in case (though unlikely for chat/completions endpoint)
      if (data.data && Array.isArray(data.data)) {
        return data.data
          .map((item: unknown) => {
            if (!item || typeof item !== 'object') return undefined;
            const record = item as Record<string, unknown>;
            const url = record.url;
            const b64 = record.b64_json;
            if (typeof url === 'string') return url;
            if (typeof b64 === 'string') return b64;
            return undefined;
          })
          .filter(
            (v: unknown): v is string => typeof v === 'string' && v.length > 0,
          );
      }

      return [];
    } catch (error) {
      aiLogger.error('[GPTImageAgent] Error:', error);
      throw error;
    }
  }

  private extractUrls(text: string): string[] {
    const urlRegex = /(https?:\/\/[^\s)]+)/g;
    const matches = text.match(urlRegex);
    return matches || [];
  }
}
