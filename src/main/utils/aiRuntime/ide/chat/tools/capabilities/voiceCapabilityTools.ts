/**
 * voiceCapabilityTools — 内核语音工具执行器与定义
 *
 * 口径：转写/合成失败统一转 error: 前缀；speak 仅在 play=true 时播放。
 */

import { tool as aiTool } from 'ai';
import type { ToolSet } from 'ai';
import { declareToolTiers } from '../../ideToolLoadModeCore';
import {
  speakInputSchema,
  transcribeInputSchema,
} from './agentCapabilityToolSchemas';

/** 语音工具依赖（主进程注入） */
export interface VoiceToolDeps {
  /** 解析工作区相对路径 */
  resolvePath: (value: string) => string;
  /** 音频转写 */
  transcribe: (input: {
    audioPath: string;
    language?: string;
  }) => Promise<{ text: string; engine: string }>;
  /** 文本合成 wav */
  synthesize: (input: {
    text: string;
    outDir: string;
  }) => Promise<{ ok: true; filePath: string } | { ok: false; reason: string }>;
  /** 播放 wav */
  play: (filePath: string) => Promise<void>;
  /** wav 输出目录 */
  outDir: string;
}

/** 执行 transcribe 工具 */
export async function runTranscribeTool(
  input: { path: string; language?: 'auto' | 'zh' | 'en' },
  deps: Pick<VoiceToolDeps, 'resolvePath' | 'transcribe'>,
): Promise<string> {
  try {
    const audioPath = deps.resolvePath(input.path);
    const language = input.language === 'auto' ? undefined : input.language;
    const result = await deps.transcribe({
      audioPath,
      ...(language ? { language } : {}),
    });
    return JSON.stringify({ text: result.text, engine: result.engine });
  } catch (error) {
    return `error: ${error instanceof Error ? error.message : String(error)}`;
  }
}

/** 执行 speak 工具 */
export async function runSpeakTool(
  input: { text: string; play?: boolean },
  deps: Pick<VoiceToolDeps, 'outDir' | 'synthesize' | 'play'>,
): Promise<string> {
  try {
    const text = input.text.trim();
    if (!text) {
      return 'error: 合成文本为空';
    }
    const result = await deps.synthesize({ text, outDir: deps.outDir });
    if (!result.ok) {
      return `error: ${result.reason}`;
    }
    if (input.play === true) {
      try {
        await deps.play(result.filePath);
      } catch (error) {
        return `error: 音频已生成（${result.filePath}），但播放失败：${error instanceof Error ? error.message : String(error)}`;
      }
    }
    return JSON.stringify({
      filePath: result.filePath,
      played: input.play === true,
    });
  } catch (error) {
    return `error: ${error instanceof Error ? error.message : String(error)}`;
  }
}

/** 创建语音工具定义 */
export function createVoiceCapabilityToolEntries(
  deps: VoiceToolDeps,
  descriptions: { transcribe: string; speak: string },
): ToolSet {
  return {
    transcribe: declareToolTiers(
      aiTool({
        description: descriptions.transcribe,
        inputSchema: transcribeInputSchema,
        execute: async (input: {
          path: string;
          language?: 'auto' | 'zh' | 'en';
        }) => runTranscribeTool(input, deps),
      }),
      { loadMode: 'discoverable', approvalTier: () => 'read' },
    ),
    speak: declareToolTiers(
      aiTool({
        description: descriptions.speak,
        inputSchema: speakInputSchema,
        execute: async (input: { text: string; play?: boolean }) =>
          runSpeakTool(input, deps),
      }),
      { loadMode: 'discoverable', approvalTier: () => 'read' },
    ),
  };
}
