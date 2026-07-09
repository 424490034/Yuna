import { execFile } from 'child_process';
import fs from 'fs';
import path from 'path';
import { app } from 'electron';
import { KK_VOICE_CACHE_PATH } from '../../../../../../config/folderAssets';
import type { EdgeVoiceConfig } from '../../../../types/ai/aikkVoiceTypes';

/** Edge TTS 合成选项 */
interface EdgeSynthesizeOptions {
  /** 语音名称，覆盖默认配置 */
  voice?: string;
  /** 语速，如 "+0%"、"+20%"、"-10%" */
  rate?: string;
  /** 输出文件路径 */
  outputFile?: string;
}

/** Edge TTS 引擎，通过 Python edge-tts 模块实现语音合成 */
class EdgeTTS {
  /** 默认语音名称 */
  private defaultVoice: string;
  /** 默认语速 */
  private defaultRate: string;

  constructor(config: EdgeVoiceConfig) {
    this.defaultVoice = config.voice || 'zh-CN-XiaoxiaoNeural';
    this.defaultRate = config.rate || '+0%';
  }

  /** 合成语音，返回 MP3 文件路径 */
  async synthesize(text: string, options?: EdgeSynthesizeOptions): Promise<string> {
    /** 参数校验：文本不能为空 */
    if (!text || !text.trim()) {
      throw new Error('合成文本为空');
    }

    /** 合成参数，优先使用传入选项，否则使用默认配置 */
    const voice = options?.voice || this.defaultVoice;
    const rate = options?.rate || this.defaultRate;
    const outputFile = options?.outputFile || this.getDefaultOutputPath();

    /** 写入临时文本文件，避免命令行参数过长或特殊字符问题 */
    const tempTextFile = path.join(app.getPath('temp'), `aikk-edge-text-${Date.now()}.txt`);
    fs.writeFileSync(tempTextFile, text.trim(), 'utf8');

    try {
      /** 执行 edge-tts 命令合成语音 */
      await this.execEdgeTTS(tempTextFile, voice, rate, outputFile);

      /** 校验输出文件存在 */
      if (!fs.existsSync(outputFile)) {
        throw new Error('Edge TTS 合成失败：输出文件不存在');
      }

      return outputFile;
    } finally {
      /** 清理临时文本文件 */
      try {
        fs.unlinkSync(tempTextFile);
      } catch {
        /* 忽略清理失败 */
      }
    }
  }

  /** 执行 edge-tts 命令，使用 execFile 防止命令注入 */
  private execEdgeTTS(textFile: string, voice: string, rate: string, outputFile: string): Promise<void> {
    return new Promise((resolve, reject) => {
      /** 命令行参数 */
      const args = [
        '-m', 'edge_tts',
        '--voice', voice,
        '--rate', rate,
        '--file', textFile,
        '--write-media', outputFile,
      ];

      /** 执行 Python edge-tts 模块 */
      execFile('python', args, { timeout: 30000 }, (error) => {
        if (error) {
          reject(new Error(`Edge TTS 合成失败: ${error.message}`));
          return;
        }
        resolve();
      });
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

    return path.join(tempDir, `edge_${Date.now()}.mp3`);
  }

  /** 检查 edge-tts 是否可用（静态方法） */
  static async checkAvailable(): Promise<{ available: boolean; error?: string }> {
    return new Promise((resolve) => {
      /** 尝试执行 edge-tts 版本检测命令 */
      execFile('python', ['-m', 'edge_tts', '--version'], { timeout: 5000 }, (error, stdout) => {
        if (error) {
          resolve({ available: false, error: `edge-tts 不可用: ${error.message}` });
          return;
        }

        /** 提取版本号 */
        const version = stdout.trim() || 'unknown';
        resolve({ available: true, error: version });
      });
    });
  }

  /** 检查 Python 环境是否可用（静态方法） */
  static async checkPython(): Promise<{ available: boolean; command: string; version: string; error?: string }> {
    return new Promise((resolve) => {
      /** 尝试执行 Python 版本检测命令 */
      execFile('python', ['--version'], { timeout: 5000 }, (error, stdout) => {
        if (error) {
          resolve({
            available: false,
            command: 'python',
            version: '',
            error: `Python 环境不可用: ${error.message}`,
          });
          return;
        }

        /** 提取版本号 */
        const versionMatch = stdout.match(/Python\s+([\d.]+)/);
        const version = versionMatch?.[1] || stdout.trim();

        resolve({
          available: true,
          command: 'python',
          version,
        });
      });
    });
  }
}

export default EdgeTTS;
