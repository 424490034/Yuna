import https from 'https';
import fs from 'fs';
import path from 'path';
import { KK_VOICE_CACHE_PATH } from '../../../../../../config/folderAssets';
import type { MiniMaxVoiceConfig } from '../../../../types/ai/aikkVoiceTypes';

/** MiniMax TTS 合成选项 */
interface MiniMaxSynthesizeOptions {
  /** 音色 ID，覆盖默认配置 */
  voiceId?: string;
  /** 情绪类型 */
  emotion?: string;
  /** 输出文件路径 */
  outputFile?: string;
  /** 语速 (0.5~2.0) */
  speed?: number;
  /** 音量 (0~10) */
  vol?: number;
  /** 音调 */
  pitch?: number;
}

/** MiniMax API 响应结构 */
interface MiniMaxApiResponse {
  /** 基础响应信息 */
  base_resp: {
    /** 状态码，0 表示成功 */
    status_code: number;
    /** 状态描述 */
    status_msg: string;
  };
  /** 音频数据（hex 编码） */
  data?: {
    /** hex 编码的音频数据 */
    audio: string;
  };
  /** 附加信息 */
  extra_info?: {
    /** 音频时长（毫秒） */
    audio_length: number;
  };
}

/** MiniMax TTS 支持的情绪列表 */
const MINIMAX_EMOTIONS: Record<string, string> = {
  happy: '高兴',
  sad: '悲伤',
  angry: '愤怒',
  fearful: '害怕',
  disgusted: '厌恶',
  surprised: '惊讶',
  calm: '平静',
};

/** MiniMax TTS 引擎，调用 MiniMax 开放平台 Speech 2.5 语音合成 API */
class MiniMaxTTS {
  /** API Key */
  private apiKey: string;
  /** 模型名称 */
  private model: string;
  /** 默认音色 ID */
  private defaultVoiceId: string;
  /** 默认语速 */
  private defaultSpeed: number;
  /** 默认音量 */
  private defaultVol: number;
  /** 默认音调 */
  private defaultPitch: number;
  /** 默认情绪 */
  private defaultEmotion: string;

  constructor(config: MiniMaxVoiceConfig) {
    this.apiKey = config.apiKey;
    this.model = config.model || 'speech-2.5-turbo-preview';
    this.defaultVoiceId = config.voiceId || 'female-tianmei';
    this.defaultSpeed = config.speed || 1.1;
    this.defaultVol = config.vol || 3.0;
    this.defaultPitch = 0;
    this.defaultEmotion = config.emotion || 'happy';
  }

  /** 合成语音，返回 MP3 文件路径 */
  async synthesize(
    text: string,
    options?: MiniMaxSynthesizeOptions,
  ): Promise<string> {
    /** 参数校验：API Key 必须存在 */
    if (!this.apiKey) {
      throw new Error('MiniMax API Key 未设置');
    }

    /** 参数校验：文本不能为空 */
    if (!text || !text.trim()) {
      throw new Error('合成文本为空');
    }

    /** 合成参数，优先使用传入选项，否则使用默认配置 */
    const voiceId = options?.voiceId || this.defaultVoiceId;
    const emotion = options?.emotion || this.defaultEmotion;
    const speed = options?.speed || this.defaultSpeed;
    const vol = options?.vol || this.defaultVol;
    const pitch =
      options?.pitch !== undefined ? options.pitch : this.defaultPitch;
    const outputFile = options?.outputFile || this.getDefaultOutputPath();

    /** 构建请求体 */
    const requestBody = JSON.stringify({
      model: this.model,
      text: text.trim(),
      stream: false,
      voice_setting: {
        voice_id: voiceId,
        speed,
        vol,
        pitch,
        emotion,
      },
      audio_setting: {
        sample_rate: 32000,
        bitrate: 128000,
        format: 'mp3',
      },
    });

    /** 发送请求并获取音频 hex 数据 */
    const audioHex = await this.makeRequest(requestBody);

    /** 校验返回数据非空 */
    if (!audioHex) {
      throw new Error('MiniMax API 未返回音频数据');
    }

    /** 将 hex 数据写入 MP3 文件 */
    const audioBuffer = Buffer.from(audioHex, 'hex');
    fs.writeFileSync(outputFile, audioBuffer);

    return outputFile;
  }

  /** 发送 HTTPS 请求到 MiniMax API，返回音频 hex 字符串 */
  private makeRequest(body: string): Promise<string> {
    return new Promise((resolve, reject) => {
      /** 请求选项 */
      const reqOptions: https.RequestOptions = {
        hostname: 'api.minimaxi.com',
        path: '/v1/t2a_v2',
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${this.apiKey}`,
          'Content-Length': Buffer.byteLength(body),
        },
        timeout: 60000,
      };

      /** 发起 HTTPS 请求 */
      const req = https.request(reqOptions, (res) => {
        /** 响应数据缓冲 */
        let data = '';

        /** 逐块接收数据 */
        res.on('data', (chunk: Buffer) => {
          data += chunk.toString();
        });

        /** 数据接收完毕后解析响应 */
        res.on('end', () => {
          try {
            const parsed: MiniMaxApiResponse = JSON.parse(data);

            /** 检查 API 状态码 */
            if (parsed.base_resp?.status_code !== 0) {
              reject(
                new Error(
                  `MiniMax API error ${parsed.base_resp?.status_code}: ${parsed.base_resp?.status_msg}`,
                ),
              );
              return;
            }

            /** 返回音频 hex 数据 */
            resolve(parsed.data?.audio || '');
          } catch (e) {
            reject(
              new Error(
                `MiniMax 响应解析失败: ${e instanceof Error ? e.message : 'unknown'}`,
              ),
            );
          }
        });
      });

      /** 请求错误处理 */
      req.on('error', (err) => {
        reject(new Error(`MiniMax 请求失败: ${err.message}`));
      });

      /** 请求超时处理 */
      req.on('timeout', () => {
        req.destroy();
        reject(new Error('MiniMax 请求超时'));
      });

      /** 写入请求体并结束请求 */
      req.write(body);
      req.end();
    });
  }

  /** 获取默认输出路径，使用 temp 子目录存放动态合成文件 */
  private getDefaultOutputPath(): string {
    /** 临时合成文件目录 */
    const tempDir = path.join(KK_VOICE_CACHE_PATH, 'temp');

    /** 创建临时目录 */
    if (!fs.existsSync(tempDir)) {
      fs.mkdirSync(tempDir, { recursive: true });
    }

    return path.join(tempDir, `minimax_${Date.now()}.mp3`);
  }

  /** 检测 API 连通性，通过合成短文本验证 */
  async checkConnection(): Promise<{ available: boolean; error?: string }> {
    if (!this.apiKey) {
      return { available: false, error: 'API Key 未设置' };
    }

    try {
      await this.synthesize('测试', {
        outputFile: this.getDefaultOutputPath(),
      });
      return { available: true };
    } catch (e) {
      return {
        available: false,
        error: e instanceof Error ? e.message : '未知错误',
      };
    }
  }

  /** 根据文本内容自动检测情绪 */
  static detectEmotion(text: string): string {
    /** 开心/兴奋情绪关键词 */
    if (
      text.match(
        /[!！]{2,}|太棒|太厉害|成功|完成|耶|哇|恭喜|开心|棒|好哒|搞定|好的|收到|没问题|可以|漂亮|厉害|优秀|不错|给力|牛|赞|爽|妙|绝|哈哈|嘻嘻|嘿嘿|加油|冲|干得好/,
      )
    ) {
      return 'happy';
    }

    /** 惊讶情绪关键词 */
    if (
      text.match(
        /天哪|居然|不敢相信|竟然|意想不到|没想到|什么|真的吗|哇塞|我靠|卧槽|神了|amazing|wow|omg/i,
      )
    ) {
      return 'surprised';
    }

    /** 悲伤情绪关键词 */
    if (
      text.match(
        /呜|难过|失败|抱歉|对不起|不好意思|遗憾|可惜|糟糕|不行|出错|报错|bug|崩了|挂了|凉了/i,
      )
    ) {
      return 'sad';
    }

    /** 害怕/紧张情绪关键词 */
    if (
      text.match(
        /错误|崩溃|警告|紧急|危险|注意|小心|完蛋|糟了|坏了|出事|不妙|异常|断开|断连|超时|不健康|告警/,
      )
    ) {
      return 'fearful';
    }

    /** 愤怒情绪关键词 */
    if (
      text.match(/生气|愤怒|气死|可恶|烦死|讨厌|受不了|太过分|无语|离谱|荒唐/)
    ) {
      return 'angry';
    }

    /** 厌恶情绪关键词 */
    if (text.match(/恶心|讨厌|烦|垃圾|辣鸡|渣/)) {
      return 'disgusted';
    }

    /** 平静/温柔情绪关键词 */
    if (
      text.match(
        /休息|晚安|睡觉|安静|轻柔|温柔|早安|注意身体|保重|辛苦|慢慢|别急|没事|放心|陪你|在的|已恢复|已连接|恢复正常/,
      )
    ) {
      return 'calm';
    }

    /** 默认返回开心情绪 */
    return 'happy';
  }

  /** 获取支持的情绪列表 */
  static getEmotions(): Record<string, string> {
    return { ...MINIMAX_EMOTIONS };
  }
}

export default MiniMaxTTS;
