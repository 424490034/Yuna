/**
 * RE 设置存储：`<配置目录>/re/settings.json`（目前为 training kit 目录）。
 */
import path from 'node:path';
import type { ReSettings } from '../../../shared/localLlm/rePractice';
import { readJson, writeJsonAtomic } from './adventureJsonFile';

// 默认设置
export function defaultReSettings(): ReSettings {
  return { kitDir: '' };
}

// 读取 RE 设置
export async function readReSettings(dir: string): Promise<ReSettings> {
  const raw = await readJson<unknown>(path.join(dir, 'settings.json'), null);
  if (typeof raw !== 'object' || raw === null) return defaultReSettings();
  const record = raw as Record<string, unknown>;
  return { kitDir: typeof record.kitDir === 'string' ? record.kitDir : '' };
}

// 保存 RE 设置
export async function writeReSettings(dir: string, settings: ReSettings): Promise<ReSettings> {
  const next: ReSettings = { kitDir: settings.kitDir.trim() };
  await writeJsonAtomic(path.join(dir, 'settings.json'), next);
  return next;
}
