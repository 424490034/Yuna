/**
 * RE 设置存储：`<配置目录>/re/settings.json`（目前为 training kit 目录）。
 */
import path from 'node:path';
import type { ReSettings } from '../../../shared/localLlm/rePractice';
import { readJson, writeJsonAtomic } from './adventureJsonFile';

// 默认设置
export function defaultReSettings(): ReSettings {
  return { kitDir: '', maxToolRounds: 12, modelId: '', skills: true, skillsDir: '' };
}

// 规范化工具轮数
function normalizeRounds(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return 12;
  return Math.min(64, Math.max(1, Math.floor(value)));
}

// 读取 RE 设置
export async function readReSettings(dir: string): Promise<ReSettings> {
  const raw = await readJson<unknown>(path.join(dir, 'settings.json'), null);
  if (typeof raw !== 'object' || raw === null) return defaultReSettings();
  const record = raw as Record<string, unknown>;
  return {
    kitDir: typeof record.kitDir === 'string' ? record.kitDir : '',
    maxToolRounds: normalizeRounds(record.maxToolRounds),
    modelId: typeof record.modelId === 'string' ? record.modelId : '',
    skills: record.skills !== false,
    skillsDir: typeof record.skillsDir === 'string' ? record.skillsDir : '',
  };
}

// 保存 RE 设置
export async function writeReSettings(dir: string, settings: ReSettings): Promise<ReSettings> {
  const next: ReSettings = {
    kitDir: settings.kitDir.trim(),
    maxToolRounds: normalizeRounds(settings.maxToolRounds),
    modelId: settings.modelId.trim(),
    skills: settings.skills !== false,
    skillsDir: settings.skillsDir.trim(),
  };
  await writeJsonAtomic(path.join(dir, 'settings.json'), next);
  return next;
}
