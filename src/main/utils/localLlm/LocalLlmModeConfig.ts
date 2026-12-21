/**
 * 按模型、按模式的本地模型覆盖设置（加载设置 / 采样 / 系统提示词）的持久化。
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import {
  LOCAL_LLM_APP_MODES,
  type LocalLlmAllModeDefaults,
  type LocalLlmAppMode,
  type LocalLlmModeDefaults,
} from '../../../shared/localLlm/contracts';

// 模式默认配置文件路径
export function modeDefaultsConfigPath(configDir: string): string {
  return path.join(configDir, 'model-mode-defaults.json');
}

// 判断是否为非数组对象
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

// 判断是否有效模式
export function isLocalLlmAppMode(value: string): value is LocalLlmAppMode {
  return (LOCAL_LLM_APP_MODES as readonly string[]).includes(value);
}

// 读取全部模式默认配置；非法结构返回空对象
export async function readModeDefaultsConfig(
  configDir: string,
): Promise<LocalLlmAllModeDefaults> {
  try {
    const raw = await fs.readFile(modeDefaultsConfigPath(configDir), 'utf8');
    const parsed: unknown = JSON.parse(raw);
    if (!isRecord(parsed)) {
      return {};
    }
    const result: LocalLlmAllModeDefaults = {};
    for (const [modelId, modes] of Object.entries(parsed)) {
      if (!isRecord(modes)) {
        continue;
      }
      const modeMap: Partial<Record<LocalLlmAppMode, LocalLlmModeDefaults>> = {};
      for (const [mode, entry] of Object.entries(modes)) {
        if (
          !isLocalLlmAppMode(mode) ||
          !isRecord(entry) ||
          (entry.load !== null && !isRecord(entry.load)) ||
          (entry.sampling !== null && !isRecord(entry.sampling)) ||
          typeof entry.systemPrompt !== 'string'
        ) {
          continue;
        }
        modeMap[mode] = entry as unknown as LocalLlmModeDefaults;
      }
      if (Object.keys(modeMap).length > 0) {
        result[modelId] = modeMap;
      }
    }
    return result;
  } catch {
    return {};
  }
}

// 写入全部模式默认配置
export async function writeModeDefaultsConfig(
  configDir: string,
  config: LocalLlmAllModeDefaults,
): Promise<void> {
  await fs.mkdir(configDir, { recursive: true });
  await fs.writeFile(
    modeDefaultsConfigPath(configDir),
    `${JSON.stringify(config, null, 2)}\n`,
    'utf8',
  );
}
