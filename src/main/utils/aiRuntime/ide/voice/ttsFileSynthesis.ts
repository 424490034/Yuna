/**
 * TTS 文件合成（按入口 profile 落 wav，供 OneBot 等需要音频文件的通道使用）
 *
 * 口径：
 * - 引擎 / 音色 / 语速 / 音量统一由入口 profile 解析，调用方只决定入口与文本；
 * - 首选引擎失败按「Edge → 系统语音」顺序回退（system 跨平台落文件能力不完整、
 *   GPT-SoVITS 不支持导出，均以回退结果为准）；
 * - 失败降级为结果对象，不抛错；失败时清理半成品文件。
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import type { TtsEntryId, TtsVoiceParams } from '../../../../../shared/ide/voiceTtsSettings';
import { resolveTtsProfileForEntry, resolveVoiceProfileForEntry, mergeVoiceProfile } from './voiceSettingsCore';
import { toErrorMessage } from './ttsEngines/types';
import {
  synthesizeEdgeWavFile,
  synthesizeLocalWavFile,
  synthesizeSystemWavFile,
} from './ttsFileWriters';

/** 文件合成入参 */
export interface SynthesizeTtsFileParams {
  /** 待合成文本 */
  text: string;
  /** wav 输出目录（不存在时自动创建） */
  outDir: string;
  /** 调用入口（决定使用哪份定制化配置；缺省全局） */
  entry?: TtsEntryId;
}

/** 文件合成结果 */
export type SynthesizeTtsFileResult =
  | { ok: true; filePath: string }
  | { ok: false; reason: string };

/** 可注入依赖（测试替换各引擎实现与 profile） */
export interface TtsFileSynthDeps {
  /** 解析入口 profile */
  resolveProfile?: (entry?: TtsEntryId) => TtsVoiceParams;
  /** 系统语音落文件 */
  synthSystem?: (text: string, profile: TtsVoiceParams, outPath: string) => Promise<void>;
  /** Edge 合成落文件 */
  synthEdge?: (text: string, profile: TtsVoiceParams, outPath: string) => Promise<void>;
  /** 本地模型合成落文件 */
  synthLocal?: (text: string, profile: TtsVoiceParams, outPath: string) => Promise<void>;
  /** 临时目录 */
  tempDir?: () => string;
}

/** 文件合成引擎标识 */
type FileEngine = TtsVoiceParams['engine'];

/** 按首选引擎生成回退顺序（远端优先回退，系统语音作最终兜底） */
function buildEngineChain(engine: FileEngine): FileEngine[] {
  if (engine === 'system') {
    return ['system', 'edge'];
  }
  if (engine === 'local') {
    return ['local', 'edge', 'system'];
  }
  return ['edge', 'system'];
}

/**
 * 按入口 profile 合成 wav 文件
 *
 * @param params 合成入参
 * @param deps 可注入依赖（测试替换）
 * @returns 合成结果（失败降级为结果对象，不抛错）
 */
export async function synthesizeTtsFile(
  params: SynthesizeTtsFileParams,
  deps: TtsFileSynthDeps = {},
): Promise<SynthesizeTtsFileResult> {
  const text = params.text.trim();
  if (!text) {
    return { ok: false, reason: '合成文本为空' };
  }
  const tempDir = deps.tempDir ?? (() => os.tmpdir());
  const resolveProfile =
    deps.resolveProfile ??
    // info 默认解析：既有 overrides 链结果为 base + 音色档案合并（档案 > overrides，onebot 入口档案能力）
    ((entry?: TtsEntryId) => {
      const base = resolveTtsProfileForEntry(entry);
      const profile = resolveVoiceProfileForEntry(entry);
      return profile ? mergeVoiceProfile(base, profile) : base;
    });
  const profile = resolveProfile(params.entry);
  /** 各引擎合成实现 */
  const runners: Record<FileEngine, (value: string, p: TtsVoiceParams, out: string) => Promise<void>> = {
    system: deps.synthSystem ?? synthesizeSystemWavFile,
    edge:
      deps.synthEdge ??
      ((value, p, out) => synthesizeEdgeWavFile(value, p, out, tempDir)),
    local:
      deps.synthLocal ??
      ((value, p, out) => synthesizeLocalWavFile(value, p, out, tempDir)),
  };
  await fs.promises.mkdir(params.outDir, { recursive: true });
  const filePath = path.join(params.outDir, `tts-file-${randomUUID()}.wav`);
  /** 逐级失败原因 */
  const failures: string[] = [];
  for (const engine of buildEngineChain(profile.engine)) {
    try {
      await runners[engine](text, profile, filePath);
      return { ok: true, filePath };
    } catch (error) {
      failures.push(`${engine}：${toErrorMessage(error)}`);
      // info 失败可能留下半成品，进入下一级前清理
      try {
        await fs.promises.unlink(filePath);
      } catch {
        // info 文件未创建
      }
    }
  }
  return { ok: false, reason: `语音合成失败（${failures.join('；')}）` };
}
