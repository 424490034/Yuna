/**
 * ttsSettingsCore — 朗读参数解析核心
 *
 * 口径：设置项（ide-yuna-settings 的 tts 域）> 环境变量 > 内置缺省（不覆盖系统默认）。
 * /speak 命令与朗读宿主共享同一解析，保证两条入口行为一致。
 */

import { StoreStorageKey } from '../../../../consts';
import { getIdeYunaSettingsStore } from '../chat/ideYunaSettingsStore';
import {
  normalizeTtsRate,
  normalizeTtsSettings,
} from '../../../../../shared/ide/ttsSettings';

/** 环境变量名：朗读音色 */
export const TTS_VOICE_ENV = 'YUAN_TTS_VOICE';

/** 环境变量名：朗读语速 */
export const TTS_RATE_ENV = 'YUAN_TTS_RATE';

/** 解析后的单段朗读参数（未设置字段缺省，不覆盖系统默认） */
export interface ResolvedTtsOptions {
  /** 音色名 */
  voice?: string;
  /** 语速（-10~10） */
  rate?: number;
}

/** 解析输入（注入设置快照与环境变量源，测试可覆盖） */
export interface ResolveTtsOptionsInput {
  /** 设置快照（缺省读进程内 IDE 设置存储） */
  settingsRoot?: Record<string, unknown>;
  /** 环境变量源（缺省 process.env） */
  env?: NodeJS.ProcessEnv;
}

/** 读取 IDE 设置快照（缺失或读取失败返回空对象，保证朗读永不劣化） */
function readSettingsRoot(): Record<string, unknown> {
  try {
    const stored = getIdeYunaSettingsStore().get(
      StoreStorageKey.IdeYunaSettingsStore,
    ) as Record<string, unknown> | undefined;
    if (!stored || typeof stored !== 'object' || Array.isArray(stored)) {
      return {};
    }
    return stored;
  } catch {
    return {};
  }
}

/** 从环境变量解析语速（未设置/非法/空白返回 null） */
function readEnvRate(env: NodeJS.ProcessEnv): number | null {
  const raw = env[TTS_RATE_ENV];
  if (raw === undefined || raw.trim() === '') {
    return null;
  }
  return normalizeTtsRate(Number(raw));
}

/**
 * 解析朗读参数：设置项 > 环境变量 > 内置缺省
 * @param input 设置快照与环境变量源（缺省读进程值）
 * @returns 未设置字段缺省的单段朗读参数
 */
export function resolveTtsOptions(input?: ResolveTtsOptionsInput): ResolvedTtsOptions {
  const root = input?.settingsRoot ?? readSettingsRoot();
  const env = input?.env ?? process.env;
  // info 逐字段回落：设置项未设置的字段按环境变量补齐
  const settings = normalizeTtsSettings(root.tts);
  const voice = settings.voice || (env[TTS_VOICE_ENV] ?? '').trim();
  const rate = settings.rate ?? readEnvRate(env);
  return {
    ...(voice ? { voice } : {}),
    ...(rate !== null ? { rate } : {}),
  };
}
