/**
 * 网页工具设置存储：`<配置目录>/web-tools.json`。
 */
import path from 'node:path';
import type { WebSearchProvider, WebToolSettings } from '../../../shared/localLlm/web';
import { DEFAULT_WEB_SETTINGS } from '../../../shared/localLlm/web';
import { readJson, writeJsonAtomic } from './adventureJsonFile';

// 提供方列表
const PROVIDERS: WebSearchProvider[] = ['duckduckgo', 'brave', 'searxng'];

// 规范化设置
function normalize(raw: unknown): WebToolSettings {
  if (typeof raw !== 'object' || raw === null) return { ...DEFAULT_WEB_SETTINGS };
  const r = raw as Record<string, unknown>;
  return {
    enabled: r.enabled === true,
    provider: PROVIDERS.includes(r.provider as WebSearchProvider)
      ? (r.provider as WebSearchProvider)
      : 'duckduckgo',
    searxngUrl: typeof r.searxngUrl === 'string' ? r.searxngUrl.trim() : '',
    allowLocal: r.allowLocal === true,
    braveKey: typeof r.braveKey === 'string' ? r.braveKey.trim() : '',
  };
}

// 读取网页工具设置
export async function readWebSettings(dir: string): Promise<WebToolSettings> {
  const raw = await readJson<unknown>(path.join(dir, 'web-tools.json'), null);
  return normalize(raw);
}

// 保存网页工具设置
export async function writeWebSettings(dir: string, settings: WebToolSettings): Promise<WebToolSettings> {
  const next = normalize(settings);
  await writeJsonAtomic(path.join(dir, 'web-tools.json'), next);
  return next;
}
