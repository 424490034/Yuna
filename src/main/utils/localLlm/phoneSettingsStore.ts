/**
 * 手机访问设置存储：`<配置目录>/phone.json`（开关、端口、配对码）。
 */
import path from 'node:path';
import { PHONE_DEFAULT_PORT } from '../../../shared/localLlm/phone';
import { newToken } from './phoneServer';
import { readJson, writeJsonAtomic } from './adventureJsonFile';

// 手机访问设置
export interface PhoneSettings {
  enabled: boolean;
  port: number;
  token: string;
}

// 规范化设置（缺配对码时生成一个）
export function normalizePhoneSettings(raw: unknown): PhoneSettings {
  const r = (raw ?? {}) as Record<string, unknown>;
  const port =
    typeof r.port === 'number' && Number.isFinite(r.port)
      ? Math.min(65535, Math.max(1024, Math.floor(r.port)))
      : PHONE_DEFAULT_PORT;
  const token = typeof r.token === 'string' && r.token.trim() ? r.token.trim() : newToken();
  return { enabled: r.enabled === true, port, token };
}

// 读取设置（第一次读取会写入生成的配对码）
export async function readPhoneSettings(dir: string): Promise<PhoneSettings> {
  const file = path.join(dir, 'phone.json');
  const raw = await readJson<unknown>(file, null);
  const next = normalizePhoneSettings(raw);
  if (raw === null) await writeJsonAtomic(file, next);
  return next;
}

// 保存设置
export async function writePhoneSettings(dir: string, patch: Partial<PhoneSettings>): Promise<PhoneSettings> {
  const file = path.join(dir, 'phone.json');
  const current = normalizePhoneSettings(await readJson<unknown>(file, null));
  const next = normalizePhoneSettings({ ...current, ...patch });
  await writeJsonAtomic(file, next);
  return next;
}
