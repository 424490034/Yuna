import fs from 'fs';
import path from 'path';
import mainWindowHolder from '../../../../mainWindow';
import { KK_VOICE_CACHE_PATH } from '../../../../../../config/folderAssets';
import { VoiceConfigStore } from './voiceConfigStore';
import VoiceCacheService from './voiceCacheService';
import TTSEngineFactory from './ttsEngineFactory';
import { EmotionDetector } from './emotionDetector';
import type { AIKKVoiceConfig, TTSEngineType } from '../../../../types/ai/aikkVoiceTypes';
import { KK_VOICE_PHRASES } from '../../../../types/ai/aikkVoiceTypes';

/** 临时合成文件子目录名 */
const TEMP_SUBDIR = 'temp';

/** 内容分析结果 */
interface ContentAnalysis {
  /** 是否跳过播报 */
  skip: boolean;
  /** 跳过原因 */
  reason: string;
  /** 检测到的情绪 */
  emotion: string;
  /** 内容分类 */
  category: string;
  /** 优先级 */
  priority: 'high' | 'normal' | 'low';
}

/** 语音播报队列项 */
interface QueueItem {
  /** 播报文本 */
  text: string;
  /** 情绪 */
  emotion: string;
  /** 优先级 */
  priority: 'high' | 'normal' | 'low';
}

/** 音频文件路径白名单字符正则（防注入） */
const SAFE_PATH_PATTERN = /^[a-zA-Z0-9:/._\-\\]+$/;

/** 语音调度服务（单例），负责播报队列管理、内容分析和音频播放 */
class VoiceService {
  /** 单例实例 */
  private static instance: VoiceService;
  /** 是否正在播报 */
  private speaking = false;
  /** 播报队列 */
  private queue: QueueItem[] = [];
  /** 最大队列长度 */
  private readonly MAX_QUEUE = 10;
  /** 当前播放的音频文件路径 */
  private currentAudioFile: string | null = null;

  /** 私有构造函数 */
  private constructor() {
    this.ensureTempDir();
  }

  /** 获取单例实例 */
  static getInstance(): VoiceService {
    if (!VoiceService.instance) {
      VoiceService.instance = new VoiceService();
    }
    return VoiceService.instance;
  }

  /** 获取临时合成文件目录路径 */
  private getTempDir(): string {
    return path.join(KK_VOICE_CACHE_PATH, TEMP_SUBDIR);
  }

  /** 确保临时目录存在 */
  private ensureTempDir(): void {
    const tempDir = this.getTempDir();
    if (!fs.existsSync(tempDir)) {
      fs.mkdirSync(tempDir, { recursive: true });
    }
  }

  /** 智能播报入口，分析内容后入队或立即播报 */
  async speak(
    text: string,
    options?: { emotion?: string; priority?: 'high' | 'normal' | 'low' }
  ): Promise<{ success: boolean; error?: string }> {
    const config = VoiceConfigStore.getInstance().getConfig();

    /* 检查语音是否启用 */
    if (!config.enabled) {
      return { success: false, error: '语音未启用' };
    }

    /* 文本内容校验 */
    if (!text || text.trim().length === 0) {
      return { success: false, error: '文本为空' };
    }

    /* 内容分析，决定是否跳过及情绪/优先级 */
    const analysis = this.analyzeContent(text);
    if (analysis.skip) {
      return { success: true };
    }

    const emotion = options?.emotion || analysis.emotion;
    const priority = options?.priority || analysis.priority;

    /* 队列管理：正在播报时入队 */
    if (this.speaking) {
      if (this.queue.length >= this.MAX_QUEUE) {
        if (priority === 'high') {
          this.queue.pop();
        } else {
          return { success: false, error: '播报队列已满' };
        }
      }
      if (priority === 'high') {
        this.queue.unshift({ text, emotion, priority });
      } else {
        this.queue.push({ text, emotion, priority });
      }
      return { success: true };
    }

    /* 空闲时立即播报 */
    return this.speakNow(text, emotion);
  }

  /** 立即播报，优先查找缓存，缓存未命中则通过工厂合成并播放音频 */
  private async speakNow(
    text: string,
    emotion: string
  ): Promise<{ success: boolean; error?: string }> {
    this.speaking = true;
    const cleanText = this.cleanTextForSpeech(text);

    try {
      let audioFile: string;

      /* 优先从缓存查找匹配的预设短语（O(1) 查找） */
      const cachedFile = this.findCachedAudio(cleanText, emotion);
      if (cachedFile) {
        audioFile = cachedFile;
      } else {
        /* 为 MiniMax TTS 插入停顿标记，提升语音自然度 */
        const markedText = this.addTTSPauseMarkers(cleanText, emotion);
        /* 通过 TTS 引擎工厂统一合成（自动处理降级） */
        audioFile = await TTSEngineFactory.getInstance().synthesize(markedText, { emotion });
      }

      /* 播放音频文件 */
      this.currentAudioFile = audioFile;
      await this.playAudioFile(audioFile);

      /* 清理临时文件 */
      this.cleanupTempFiles();

      return { success: true };
    } catch (err) {
      const errorMsg = err instanceof Error ? err.message : 'unknown error';
      return { success: false, error: errorMsg };
    } finally {
      this.currentAudioFile = null;

      /* 处理队列中的下一条播报（保持 speaking 状态连续性，避免竞态） */
      if (this.queue.length > 0) {
        const next = this.queue.shift()!;
        await this.speakNow(next.text, next.emotion);
      } else {
        this.speaking = false;
      }
    }
  }

  /** 从缓存中查找匹配的预设短语音频（O(1) 查找） */
  private findCachedAudio(text: string, emotion: string): string | null {
    const matchedPhrase = KK_VOICE_PHRASES.find(
      (p) => p.text === text && p.emotion === emotion
    );
    if (!matchedPhrase) {
      return null;
    }

    const cacheService = VoiceCacheService.getInstance();
    return cacheService.getCachedAudio(matchedPhrase.id);
  }

  /** 校验音频文件路径是否安全（白名单字符校验） */
  private isSafeAudioPath(filePath: string): boolean {
    if (!filePath || typeof filePath !== 'string') return false;
    return SAFE_PATH_PATTERN.test(filePath);
  }

  /** 通过 Electron BrowserWindow 播放音频文件（安全编码路径） */
  private async playAudioFile(filePath: string): Promise<void> {
    const mainWindow = mainWindowHolder.getMainWindow();
    if (!mainWindow || mainWindow.isDestroyed()) {
      throw new Error('主窗口不可用');
    }

    /* 安全校验：白名单字符校验路径 */
    if (!this.isSafeAudioPath(filePath)) {
      throw new Error('音频文件路径包含不安全字符');
    }

    return new Promise((resolve, _reject) => {
      const audioPath = filePath.replace(/\\/g, '/');
      const safePath = JSON.stringify(`file:///${audioPath}`);

      const script = `
        (function() {
          var audio = new Audio(${safePath});
          window.__aikkCurrentAudio = audio;
          window.__aikkAudioDone = false;
          audio.onended = function() { window.__aikkAudioDone = true; };
          audio.onerror = function() { window.__aikkAudioDone = true; };
          audio.play().catch(function() {});
        })();
      `;
      mainWindow.webContents.executeJavaScript(script);

      let elapsed = 0;
      const interval = setInterval(() => {
        elapsed += 500;

        if (elapsed >= 60000) {
          clearInterval(interval);
          resolve();
          return;
        }

        mainWindow.webContents
          .executeJavaScript('window.__aikkAudioDone')
          .then((done: unknown) => {
            if (done) {
              clearInterval(interval);
              mainWindow.webContents.executeJavaScript(
                'delete window.__aikkAudioDone; delete window.__aikkCurrentAudio;'
              );
              resolve();
            }
          })
          .catch(() => {
            clearInterval(interval);
            resolve();
          });
      }, 500);
    });
  }

  /** 停止当前播报并清空队列 */
  stop(): void {
    this.speaking = false;
    this.queue = [];

    if (this.currentAudioFile) {
      const mainWindow = mainWindowHolder.getMainWindow();
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.executeJavaScript(`
          if (window.__aikkCurrentAudio) {
            window.__aikkCurrentAudio.pause();
            window.__aikkCurrentAudio = null;
          }
          delete window.__aikkAudioDone;
        `);
      }
      this.currentAudioFile = null;
    }
  }

  /** 切换语音开关 */
  toggle(enabled: boolean): AIKKVoiceConfig {
    return VoiceConfigStore.getInstance().setConfig({ enabled });
  }

  /** 切换 TTS 引擎，清除工厂缓存以重新初始化 */
  setEngine(engine: TTSEngineType): AIKKVoiceConfig {
    const config = VoiceConfigStore.getInstance().setConfig({ engine });
    TTSEngineFactory.getInstance().clearCache();
    return config;
  }

  /** 智能内容分析，使用统一情绪检测器 */
  private analyzeContent(text: string): ContentAnalysis {
    /* 跳过纯代码内容（超过 200 字符且包含编程关键字） */
    if (
      /^[\s\S]*?(function|const |let |var |import |export )[\s\S]*$/i.test(
        text
      ) &&
      text.length > 200
    ) {
      return {
        skip: true,
        reason: '代码内容',
        emotion: 'calm',
        category: 'code',
        priority: 'low',
      };
    }

    /* 跳过纯数字 */
    if (/^\d+([.,\s]\d+)*$/.test(text.trim())) {
      return {
        skip: true,
        reason: '纯数字',
        emotion: 'calm',
        category: 'number',
        priority: 'low',
      };
    }

    /* 跳过纯 URL */
    if (/^https?:\/\//.test(text.trim())) {
      return {
        skip: true,
        reason: 'URL',
        emotion: 'calm',
        category: 'url',
        priority: 'low',
      };
    }

    /* 使用统一情绪检测器 */
    const emotion = EmotionDetector.detect(text);

    return {
      skip: false,
      reason: '',
      emotion,
      category: 'text',
      priority: 'normal',
    };
  }

  /** 清理文本用于语音播报，移除 Markdown 标记和特殊字符 */
  private cleanTextForSpeech(text: string): string {
    return text
      .replace(/```[\s\S]*?```/g, '')
      .replace(/`[^`]+`/g, '')
      .replace(/\*\*([^*]+)\*\*/g, '$1')
      .replace(/\*([^*]+)\*/g, '$1')
      .replace(/#{1,6}\s/g, '')
      .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
      .replace(
        /[\u{1F600}-\u{1F64F}\u{1F300}-\u{1F5FF}\u{1F680}-\u{1F6FF}\u{1F1E0}-\u{1F1FF}\u{2600}-\u{26FF}\u{2700}-\u{27BF}]/gu,
        ''
      )
      .replace(/<[^>]+>/g, '')
      .replace(/\n{2,}/g, '。')
      .replace(/\n/g, '，')
      .replace(/\s{2,}/g, ' ')
      .trim()
      .slice(0, 500);
  }

  /** 为 MiniMax TTS 插入停顿标记，提升语音自然度 */
  addTTSPauseMarkers(text: string, emotion: string): string {
    let marked = text;
    /* 破折号替换为短停顿 */
    marked = marked.replace(/(——|--)\s*/g, '<#0.4#>');
    /* 根据情绪微调 */
    if (emotion === 'thinking') {
      marked = '<#0.2#>' + marked;
    } else if (emotion === 'surprised') {
      marked = marked.replace(/([!！])/, '$1<#0.3#>');
    }
    return marked;
  }

  /** 清理临时合成文件（仅清理 temp 子目录），保留最近 keepCount 个 */
  cleanupTempFiles(keepCount = 5): void {
    try {
      const tempDir = this.getTempDir();
      if (!fs.existsSync(tempDir)) {
        return;
      }

      const files = fs
        .readdirSync(tempDir)
        .filter((f: string) => f.endsWith('.mp3'))
        .map((f: string) => ({
          name: f,
          time: fs.statSync(path.join(tempDir, f)).mtime.getTime(),
        }))
        .sort(
          (a: { time: number }, b: { time: number }) => b.time - a.time
        );

      for (let i = keepCount; i < files.length; i++) {
        try {
          fs.unlinkSync(path.join(tempDir, files[i].name));
        } catch {
          /* 忽略删除失败 */
        }
      }
    } catch {
      /* 忽略清理失败 */
    }
  }
}

export default VoiceService;
