/**
 * 本地 API 服务器设置存储：`<配置目录>/api-server.json`。
 */
import path from 'node:path';
import type { ApiServerSettings } from '../../../shared/localLlm/apiServer';
import { DEFAULT_API_SERVER_SETTINGS } from '../../../shared/localLlm/apiServer';
import { readJson, writeJsonAtomic } from './adventureJsonFile';

// 规范化设置
export function normalizeApiServerSettings(raw: unknown): ApiServerSettings {
  const r = (raw ?? {}) as Record<string, unknown>;
  const port =
    typeof r.port === 'number' && Number.isFinite(r.port)
      ? Math.min(65535, Math.max(1024, Math.floor(r.port)))
      : DEFAULT_API_SERVER_SETTINGS.port;
  return {
    autoStart: r.autoStart === true,
    port,
    bind: r.bind === 'lan' ? 'lan' : 'localhost',
    apiKey: typeof r.apiKey === 'string' ? r.apiKey.trim() : '',
    cors: r.cors !== false,
    defaultModelId: typeof r.defaultModelId === 'string' ? r.defaultModelId : '',
    unknownModelFallback: r.unknownModelFallback === true,
    autoLoadOnRequest: r.autoLoadOnRequest !== false,
    idleUnloadMinutes:
      typeof r.idleUnloadMinutes === 'number' && Number.isFinite(r.idleUnloadMinutes)
        ? Math.min(240, Math.max(0, Math.floor(r.idleUnloadMinutes)))
        : 0,
  };
}

// 读取设置
export async function readApiServerSettings(dir: string): Promise<ApiServerSettings> {
  const raw = await readJson<unknown>(path.join(dir, 'api-server.json'), null);
  return normalizeApiServerSettings(raw);
}

// 保存设置
export async function writeApiServerSettings(
  dir: string,
  settings: ApiServerSettings,
): Promise<ApiServerSettings> {
  const next = normalizeApiServerSettings(settings);
  await writeJsonAtomic(path.join(dir, 'api-server.json'), next);
  return next;
}
