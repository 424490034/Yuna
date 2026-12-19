/**
 * 本地语音合成模型就绪判定
 *
 * 口径：
 * - 就绪标记记录当前已下载模型；
 * - 原生 transformers 与 Kokoro 后端要求仓库权重目录非空；
 * - GPT-SoVITS 由本地服务自检引擎与默认音色。
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  LOCAL_TTS_MODELS,
  type LocalTtsModelId,
} from '../../../../../shared/ide/localVoiceModels';
import { TTS_MODELS_DIR } from '../../inference/localModelPaths';
import { peekTtsPipeline } from '../../inference/localVoicePipeline';
import { isGptSovitsTtsReady } from '../../inference/gptsovits/gptsovitsService';

/** 就绪标记文件名 */
const READY_MARKER = '.ready.json';

/** 读取模型就绪标记 */
async function readReadyMarker(): Promise<string | null> {
  try {
    const raw = await fs.promises.readFile(
      path.join(TTS_MODELS_DIR, READY_MARKER),
      'utf8',
    );
    const parsed = JSON.parse(raw) as { modelId?: unknown };
    return typeof parsed.modelId === 'string' ? parsed.modelId : null;
  } catch {
    return null;
  }
}

/** 仓库权重目录是否存在文件 */
async function hasRepoWeights(repo: string): Promise<boolean> {
  const candidates = [
    path.join(TTS_MODELS_DIR, ...repo.split('/')),
    path.join(TTS_MODELS_DIR, `models--${repo.replace('/', '--')}`),
  ];
  for (const dir of candidates) {
    try {
      const entries = await fs.promises.readdir(dir);
      if (entries.length > 0) {
        return true;
      }
    } catch {
      // info 目录不存在
    }
  }
  return false;
}

/**
 * 判断本地合成模型是否就绪
 * @param model 模型标识
 * @returns 是否可推理
 */
export async function isLocalTtsModelReady(model: LocalTtsModelId): Promise<boolean> {
  // info GPT-SoVITS 需引擎与默认音色同时就绪
  if (model === 'gptsovits') {
    return isGptSovitsTtsReady();
  }
  // info dsh 档：dsh 语音模型文件本体即就绪判定（无独立下载面）
  if (model === 'dsh-matcha') {
    const zh = path.join(os.homedir(), '.dsh', 'dsh-orb', 'voice', 'tts', 'matcha-icefall-zh-baker', 'model-steps-3.onnx');
    const en = path.join(os.homedir(), '.dsh', 'dsh-orb', 'voice', 'tts', 'matcha-icefall-en_US-ljspeech', 'model-steps-3.onnx');
    return fs.existsSync(zh) || fs.existsSync(en);
  }
  // info dsh 云端档：无模型文件，凭据服务就绪即视为可用（合成时凭据缺失再报错）
  if (model === 'dsh-cloud') {
    return true;
  }
  if (peekTtsPipeline(model)) {
    return true;
  }
  const markerModelId = await readReadyMarker();
  if (markerModelId !== model) {
    return false;
  }
  const spec = LOCAL_TTS_MODELS[model];
  return hasRepoWeights(spec.repo);
}
