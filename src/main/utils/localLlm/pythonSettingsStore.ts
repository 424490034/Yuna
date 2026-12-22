/**
 * Python 工具设置存储：`<配置目录>/python.json`。
 */
import path from 'node:path';
import type { PythonToolSettings } from '../../../shared/localLlm/python';
import {
  DEFAULT_PYTHON_SETTINGS,
  PYTHON_TIMEOUT_MAX,
  PYTHON_TIMEOUT_MIN,
} from '../../../shared/localLlm/python';
import { readJson, writeJsonAtomic } from './adventureJsonFile';

// 规范化设置
export function normalizePythonSettings(raw: unknown): PythonToolSettings {
  const r = (raw ?? {}) as Record<string, unknown>;
  const timeout =
    typeof r.timeoutSeconds === 'number' && Number.isFinite(r.timeoutSeconds)
      ? Math.min(PYTHON_TIMEOUT_MAX, Math.max(PYTHON_TIMEOUT_MIN, Math.round(r.timeoutSeconds)))
      : DEFAULT_PYTHON_SETTINGS.timeoutSeconds;
  return {
    enabled: r.enabled === true,
    timeoutSeconds: timeout,
  };
}

// 读取设置
export async function readPythonSettings(dir: string): Promise<PythonToolSettings> {
  const raw = await readJson<unknown>(path.join(dir, 'python.json'), null);
  return normalizePythonSettings(raw);
}

// 保存设置
export async function writePythonSettings(
  dir: string,
  settings: PythonToolSettings,
): Promise<PythonToolSettings> {
  const next = normalizePythonSettings(settings);
  await writeJsonAtomic(path.join(dir, 'python.json'), next);
  return next;
}
