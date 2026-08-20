import * as fs from 'fs';
import * as path from 'path';
import * as os from 'os';
import { app } from 'electron';
import { AIControlModel } from '../nodeServer/store/ai/control';
import { randomUUID } from 'crypto';
import { GPTAudioAgent } from './gptAudio';
import { createError } from '../ai/errors/errors';

export interface TTSOptions {
  model?: string; // tts-1 or tts-1-hd
  /**
   * 声音模型
   * - alloy: 多功能、中性 (适合新闻/通用)
   * - echo: 柔和、平衡 (偏男性)
   * - fable: 表达力强 (偏英式/中性)
   * - onyx: 深沉、稳重 (男性)
   * - nova: 充满活力 (女性)
   * - shimmer: 清晰、明亮 (女性)
   */
  voice?: 'alloy' | 'echo' | 'fable' | 'onyx' | 'nova' | 'shimmer';
  speed?: number; // 0.25 to 4.0
}

export interface STTOptions {
  model?: string; // whisper-1
  language?: string; // iso-639-1
  prompt?: string;
}

export class AIAudioAgent {
  private static instance: AIAudioAgent;

  private constructor() {}

  public static getInstance(): AIAudioAgent {
    if (!AIAudioAgent.instance) {
      AIAudioAgent.instance = new AIAudioAgent();
    }
    return AIAudioAgent.instance;
  }

  private getConfig() {
    const config = AIControlModel.query();
    // 确保 URL 不以 / 结尾
    let baseUrl = config.aiUrl.replace(/\/+$/, '');

    // 参考 AIAgent 的实现，默认追加 /v1
    // 但为了防止用户已经填写了 /v1，这里做个判断
    if (!baseUrl.endsWith('/v1')) {
      baseUrl = `${baseUrl}/v1`;
    }

    return {
      baseUrl,
      apiKey: config.apiKey,
    };
  }

  /**
   * 文本转语音 (TTS)
   * @param text 要朗读的文本
   * @param options 选项
   * @returns 生成的音频文件路径
   *  - alloy : 多功能、中性 。适合各种通用场景，如新闻播报、系统通知。
      - echo : 柔和、平衡 。声音偏向男性，听感比较温暖。
      - fable : 表达力强 。偏向英式/中性，适合讲故事或需要情感表达的场景。
      - onyx : 深沉、稳重 。典型的深沉男性声音，适合严肃内容或有声读物。
      - nova : 充满活力 。女性声音，语调轻快，适合这种互动性强的场景。
      - shimmer : 清晰、明亮 。女性声音，音质清脆，适合旁白或解说。
   */
  public async textToSpeech(
    text: string,
    options: TTSOptions = {},
  ): Promise<string> {
    const { baseUrl, apiKey } = this.getConfig();

    // info 未配置 API Key 时返回结构化错误（401），避免退化为 500 服务异常
    if (!apiKey) {
      throw createError(
        'AUTH_ERROR',
        '未配置 AI API Key，无法使用语音合成，请先在设置中完成 AI 服务配置',
        { statusCode: 401 },
      );
    }

    const url = `${baseUrl}/audio/speech`;

    const body = {
      model: options.model || 'tts-1',
      input: text,
      voice: options.voice || 'shimmer',
      speed: options.speed || 1.0,
      response_format: 'mp3',
    };

    try {
      console.log(`[AIAudioAgent] TTS Request: ${url}`);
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
          `TTS API Error: ${response.status} ${response.statusText} - ${errorText}`,
        );
      }

      const contentType = response.headers.get('content-type');
      console.log(`[AIAudioAgent] TTS Response Content-Type: ${contentType}`);

      const arrayBuffer = await response.arrayBuffer();
      const buffer = Buffer.from(arrayBuffer);

      console.log(
        `[AIAudioAgent] TTS Response Buffer Length: ${buffer.length}`,
      );

      // 如果数据量太小（小于 1KB），可能是错误信息
      if (buffer.length < 1024) {
        const contentStr = buffer.toString('utf-8');
        console.warn(
          `[AIAudioAgent] Warning: TTS response is very small. Content: ${contentStr}`,
        );
        // 尝试解析是否为 JSON 错误
        try {
          const jsonError = JSON.parse(contentStr);
          if (jsonError.error) {
            throw new Error(
              `TTS API returned JSON error despite 200 OK: ${JSON.stringify(jsonError)}`,
            );
          }
        } catch (_e) {
          // 不是 JSON，忽略
        }
      }

      // 保存到用户下载文件夹
      // 优先使用 app.getPath('downloads')，如果失败（如非Electron环境）则回退到 os.tmpdir()
      let saveDir: string;
      try {
        saveDir = app.getPath('downloads');
      } catch (_e) {
        saveDir = os.tmpdir();
      }

      const fileName = `tts-${randomUUID()}.mp3`;
      const filePath = path.join(saveDir, fileName);

      await fs.promises.writeFile(filePath, buffer);
      console.log(`[AIAudioAgent] TTS Saved to: ${filePath}`);

      return filePath;
    } catch (error) {
      console.error('[AIAudioAgent] TextToSpeech Error:', error);
      throw error;
    }
  }

  /**
   * 语音转文本 (STT) - 代理到 GPTAudioAgent (GPT-4o-Audio)
   * @param audioPath 音频文件路径
   * @param options 选项 (目前 GPTAudioAgent 实现暂忽略这些选项，使用默认的严格转录模式)
   * @returns 转录的文本
   */
  public async speechToText(
    audioPath: string,
    _options: STTOptions = {},
  ): Promise<string> {
    console.log('[AIAudioAgent] STT delegating to GPTAudioAgent...');
    return GPTAudioAgent.getInstance().speechToText(audioPath);
  }
}
