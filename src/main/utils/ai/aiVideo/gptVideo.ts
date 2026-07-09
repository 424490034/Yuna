import * as fs from 'fs';
import * as path from 'path';
import * as os from 'os';
import { app } from 'electron';
import { AIControlModel } from '../../nodeServer/store/ai/control';
import { randomUUID } from 'crypto';
import { aiLogger } from '../../logger';

export interface GenerateVideoOptions {
  model: string;
  seconds?: string;
  input_reference?: string;
  size?: string;
  character_from_task?: string;
  character_create?: boolean;
  watermark?: boolean;
  private?: boolean;
  character_url?: string;
  character_timestamps?: string;
  metadata?: string;
}

export interface VideoGenerationResult {
  id?: string;
  status?: string;
  state?: string;
  url?: string;
  data?: { url: string }[];
  assets?: { video?: string };
  [key: string]: unknown;
}

// GenerateVideoBody removed as it is no longer used

export interface RemixVideoOptions {
  [key: string]: unknown;
}

export class GPTVideoAgent {
  private static instance: GPTVideoAgent;

  private constructor() {}

  public static getInstance(): GPTVideoAgent {
    if (!GPTVideoAgent.instance) {
      GPTVideoAgent.instance = new GPTVideoAgent();
    }
    return GPTVideoAgent.instance;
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
   * 生成视频 (POST /v1/videos)
   * @param prompt 视频描述
   * @param options 选项
   * @returns 任务响应
   */
  public async generateVideo(
    prompt: string,
    options: GenerateVideoOptions,
  ): Promise<string | VideoGenerationResult> {
    const { baseUrl, apiKey } = this.getConfig();
    const config = AIControlModel.query();
    const url = `${baseUrl}/videos`;

    const formData = new FormData();
    formData.append('model', options.model || config.videoModelId || 'sora-2');
    if (prompt) formData.append('prompt', prompt);
    if (options.seconds) formData.append('seconds', options.seconds);
    if (options.input_reference)
      formData.append('input_reference', options.input_reference);
    if (options.size) formData.append('size', options.size);
    if (options.character_from_task)
      formData.append('character_from_task', options.character_from_task);
    if (options.character_create !== undefined)
      formData.append('character_create', String(options.character_create));
    if (options.watermark !== undefined)
      formData.append('watermark', String(options.watermark));
    if (options.private !== undefined)
      formData.append('private', String(options.private));
    if (options.character_url)
      formData.append('character_url', options.character_url);
    if (options.character_timestamps)
      formData.append('character_timestamps', options.character_timestamps);
    if (options.metadata) formData.append('metadata', options.metadata);

    return this.postFormDataRequest<VideoGenerationResult>(
      url,
      apiKey,
      formData,
    );
  }

  /**
   * 编辑视频 (POST /v1/videos/{video_id}/remix)
   * @param videoId 视频ID
   * @param prompt 新的提示词
   * @param options 其他选项
   */
  public async remixVideo(
    videoId: string,
    prompt: string,
    options?: RemixVideoOptions,
  ): Promise<VideoGenerationResult> {
    const { baseUrl, apiKey } = this.getConfig();
    const url = `${baseUrl}/videos/${videoId}/remix`;

    const body: Record<string, unknown> = {
      prompt,
      ...options,
    };

    return this.postRequest<VideoGenerationResult>(url, apiKey, body);
  }

  /**
   * 从已经生成任务中创建角色 (POST /v1/videos)
   * @param taskId 任务ID
   * @param name 角色名称 (Sora API specific param if needed, doc only mentions character_from_task and model)
   */
  public async createPersona(
    taskId: string,
    _name?: string, // Not used in doc example but kept for compatibility if needed
  ): Promise<VideoGenerationResult> {
    const { baseUrl, apiKey } = this.getConfig();
    const url = `${baseUrl}/videos`;

    const formData = new FormData();
    formData.append('model', 'sora-2-character');
    formData.append('character_from_task', taskId);
    // name param is not in doc for this endpoint, ignoring or adding if needed.

    return this.postFormDataRequest<VideoGenerationResult>(
      url,
      apiKey,
      formData,
    );
  }

  /**
   * 使用故事板创建视频 (POST /v1/videos)
   * @param storyboard 故事板数据 - Unused, prompt contains storyboard info
   * @param prompt 提示词
   */
  public async generateFromStoryboard(
    storyboard: unknown,
    prompt: string,
  ): Promise<VideoGenerationResult> {
    // Just reuse generateVideo with the formatted prompt
    return this.generateVideo(prompt, {
      model: 'sora-2', // Default or from config
    }) as unknown as VideoGenerationResult;
  }

  /**
   * 查询视频 (GET /v1/videos/{video_id})
   * @param videoId 视频ID
   */
  public async getVideo(videoId: string): Promise<VideoGenerationResult> {
    const { baseUrl, apiKey } = this.getConfig();
    const url = `${baseUrl}/videos/${videoId}`;
    return this.getRequest<VideoGenerationResult>(url, apiKey);
  }

  /**
   * 查询角色 (GET /v1/videos/{id})
   * @param id 角色ID
   */
  public async getPersona(id: string): Promise<VideoGenerationResult> {
    // 路径相同，逻辑相同
    return this.getVideo(id);
  }

  /**
   * 下载视频内容 (GET /v1/videos/{task_id}/content)
   * @param taskId 任务ID
   */
  public async downloadVideoContent(taskId: string): Promise<string> {
    const { baseUrl, apiKey } = this.getConfig();
    const url = `${baseUrl}/videos/${taskId}/content`;

    try {
      aiLogger.info(`[GPTVideoAgent] Download Content: ${url}`);
      const response = await fetch(url, {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${apiKey}`,
        },
      });

      if (!response.ok) {
        throw new Error(
          `Download Content Error: ${response.status} ${response.statusText}`,
        );
      }

      // 保存文件
      const saveDir = app.getPath('downloads') || os.tmpdir();
      const fileName = `video-${taskId}-${randomUUID()}.mp4`;
      const filePath = path.join(saveDir, fileName);

      const arrayBuffer = await response.arrayBuffer();
      await fs.promises.writeFile(filePath, Buffer.from(arrayBuffer));

      aiLogger.info(`[GPTVideoAgent] Saved video content to: ${filePath}`);
      return filePath;
    } catch (error) {
      aiLogger.error('[GPTVideoAgent] Download Content Error:', error);
      throw error;
    }
  }

  private async postFormDataRequest<T>(
    url: string,
    apiKey: string,
    formData: FormData,
  ): Promise<T> {
    try {
      aiLogger.info(`[GPTVideoAgent] POST FormData Request: ${url}`);
      const response = await fetch(url, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiKey}`,
          // Content-Type header should not be set manually for FormData with fetch
        },
        body: formData,
      });

      if (!response.ok) {
        const errorText = await response.text();
        throw new Error(
          `API Error: ${response.status} ${response.statusText} - ${errorText}`,
        );
      }

      const data = await response.json();
      aiLogger.info(
        '[GPTVideoAgent] Response:',
        JSON.stringify(data).substring(0, 200),
      );
      return data as T;
    } catch (error) {
      aiLogger.error('[GPTVideoAgent] Error:', error);
      throw error;
    }
  }

  private async postRequest<T>(
    url: string,
    apiKey: string,
    body: unknown,
  ): Promise<T> {
    try {
      aiLogger.info(`[GPTVideoAgent] POST Request: ${url}`);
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
          `API Error: ${response.status} ${response.statusText} - ${errorText}`,
        );
      }

      const data = await response.json();
      aiLogger.info(
        '[GPTVideoAgent] Response:',
        JSON.stringify(data).substring(0, 200),
      );
      return data as T;
    } catch (error) {
      aiLogger.error('[GPTVideoAgent] Error:', error);
      throw error;
    }
  }

  private async getRequest<T>(url: string, apiKey: string): Promise<T> {
    try {
      aiLogger.info(`[GPTVideoAgent] GET Request: ${url}`);
      const response = await fetch(url, {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'Content-Type': 'application/json',
        },
      });

      if (!response.ok) {
        const errorText = await response.text();
        throw new Error(
          `API Error: ${response.status} ${response.statusText} - ${errorText}`,
        );
      }

      const data = await response.json();
      aiLogger.info(
        '[GPTVideoAgent] Response:',
        JSON.stringify(data).substring(0, 200),
      );
      return data as T;
    } catch (error) {
      aiLogger.error('[GPTVideoAgent] Error:', error);
      throw error;
    }
  }

  private async downloadVideo(url: string): Promise<string> {
    try {
      const saveDir = app.getPath('downloads') || os.tmpdir();
      const fileName = `video-${randomUUID()}.mp4`;
      const filePath = path.join(saveDir, fileName);

      const res = await fetch(url);
      if (!res.ok)
        throw new Error(`Failed to download video: ${res.statusText}`);

      const arrayBuffer = await res.arrayBuffer();
      await fs.promises.writeFile(filePath, Buffer.from(arrayBuffer));

      aiLogger.info(`[GPTVideoAgent] Saved video to: ${filePath}`);
      return filePath;
    } catch (e) {
      aiLogger.error('[GPTVideoAgent] Download Error:', e);
      throw e;
    }
  }
}
