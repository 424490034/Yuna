import { AIControlModel } from '../../nodeServer/store/ai/control';
import { aiLogger } from '../../logger';

export interface SunoGenerateMusicOptions {
  /** 歌词内容 (Lyrics) - 在自定义模式下需提供 */
  prompt: string;
  /** 模型版本 (Model Version) - chirp-v3-0 | chirp-v3-5 */
  mv: string;
  /** 风格标签 (Style of Music) - 在自定义模式下需提供 */
  tags?: string;
  /** 标题 (Title) - 在自定义模式下需提供 */
  title?: string;
  /** 续写时的 Clip ID */
  continue_clip_id?: string;
  /** 续写时间点 */
  continue_at?: number;
  /** Infill start time */
  infill_start_s?: number | null;
  /** Infill end time */
  infill_end_s?: number | null;
  /** 提示词 */
  gpt_description_prompt?: string;
}

export interface SunoGenerateLyricsOptions {
  prompt: string;
  notify_hook?: string;
}

export class SunoMusicAgent {
  private static instance: SunoMusicAgent;

  private constructor() {}

  public static getInstance(): SunoMusicAgent {
    if (!SunoMusicAgent.instance) {
      SunoMusicAgent.instance = new SunoMusicAgent();
    }
    return SunoMusicAgent.instance;
  }

  private getConfig() {
    const config = AIControlModel.query();
    let baseUrl = config.aiUrl.replace(/\/+$/, '');
    if (baseUrl.endsWith('/v1')) {
      baseUrl = baseUrl.slice(0, -3);
    }
    return {
      baseUrl,
      apiKey: config.apiKey,
    };
  }

  private async request(path: string, options: RequestInit = {}) {
    const { baseUrl, apiKey } = this.getConfig();
    if (!apiKey || !apiKey.trim()) {
      throw new Error('Suno API Key 未配置，请在 AI 配置中填写 apiKey');
    }
    const url = `${baseUrl}${path}`;

    const headers = {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
      ...options.headers,
    };

    aiLogger.info(`[SunoMusicAgent] Request: ${url}`);

    try {
      const response = await fetch(url, {
        ...options,
        headers,
      });

      if (!response.ok) {
        const contentType = response.headers.get('content-type') ?? '';
        const errorText = await response.text();
        if (response.status === 401) {
          throw new Error(
            `Suno API 鉴权失败 (401 Unauthorized)。请检查 AI 配置中的 apiKey 是否有效，且 aiUrl 指向文档 servers 中的域名。服务端返回：${errorText}`,
          );
        }
        if (contentType.includes('text/html') && response.status === 404) {
          throw new Error(
            `Suno API 路径可能不匹配 (404)。请检查 aiUrl 是否多写了 /v1 或遗漏了域名。请求地址：${url}`,
          );
        }
        throw new Error(
          `Suno API Error: ${response.status} ${response.statusText} - ${errorText}`,
        );
      }

      const data = await response.json();
      return data;
    } catch (error) {
      aiLogger.error('[SunoMusicAgent] Error:', error);
      throw error;
    }
  }

  /**
   * 查询任务列表 (Feed)
   * GET /v1/suno/feed
   */
  public async getTaskFeed(ids?: string[], removeWatermark?: boolean) {
    const params = new URLSearchParams();
    if (ids && ids.length > 0) {
      params.append('ids', ids.join(','));
    }
    if (removeWatermark !== undefined) {
      params.append('remove_watermark', String(removeWatermark));
    }

    const queryString = params.toString();
    const path = `/v1/suno/feed${queryString ? `?${queryString}` : ''}`;

    return this.request(path, {
      method: 'GET',
    });
  }

  /**
   * 查询单个任务详情
   * GET /suno/fetch/{task_id}
   */
  public async getTask(taskId: string) {
    return this.request(`/suno/fetch/${taskId}`, {
      method: 'GET',
    });
  }

  /**
   * 批量查询任务
   * POST /suno/fetch
   */
  public async fetchTasks(taskIds: string[], action: string = 'MUSIC') {
    return this.request('/suno/fetch', {
      method: 'POST',
      body: JSON.stringify({ ids: taskIds, action }),
    });
  }

  /**
   * 生成音乐
   * POST /suno/submit/music
   */
  public async generateMusic(options: SunoGenerateMusicOptions) {
    return this.request('/suno/submit/music', {
      method: 'POST',
      body: JSON.stringify(options),
    });
  }

  /**
   * 生成歌词
   * POST /suno/submit/lyrics
   */
  public async generateLyrics(options: SunoGenerateLyricsOptions) {
    return this.request('/suno/submit/lyrics', {
      method: 'POST',
      body: JSON.stringify(options),
    });
  }

  /**
   * 上传音频 (音乐链接转成suno)
   * POST /v1/suno/uploads/audio
   */
  public async uploadAudio(url: string) {
    return this.request('/v1/suno/uploads/audio', {
      method: 'POST',
      body: JSON.stringify({ url }),
    });
  }

  /**
   * 获取完整音乐 (Concat)
   * POST /v1/suno/generate/concat/v2
   */
  public async concatMusic(clipId: string, isInfill: boolean = false) {
    return this.request('/v1/suno/generate/concat/v2', {
      method: 'POST',
      body: JSON.stringify({ clip_id: clipId, is_infill: isInfill }),
    });
  }
}
