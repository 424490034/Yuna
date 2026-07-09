// info Skill 市场三源并发搜索
// info 拉 claude-plugins.dev / skills.sh / clawhub,归一去重后返回
// info 参照 cherry-studio SkillSearchService

import { aiLogger } from '../../../../utils/logger';

// info 搜索结果内存缓存（query -> { result, expireAt }）
// info skills.sh / claude-plugins.dev 对匿名请求有速率限制（HTTP 429），
// info 相同 query 在 30 秒内复用缓存结果，避免短时间重复请求触发限速
interface CacheEntry {
  result: { success: true; results: MarketSkill[] };
  expireAt: number;
}
const searchCache = new Map<string, CacheEntry>();
const CACHE_TTL_MS = 30_000;

// info 统一搜索结果(与前端 MarketplaceSkill 对齐)
interface MarketSkill {
  slug: string;
  name: string;
  description: string;
  version: string;
  author?: string;
  // info 来源(clawhub/claude-plugins/skills.sh),用于安装时路由
  source: 'clawhub' | 'claude-plugins' | 'skills.sh';
  // info 安装标识(clawhub:slug; claude-plugins/skills.sh:owner/repo[/path])
  installIdentifier: string;
}

// info 带超时的 fetch
async function fetchJson(url: string, timeoutMs = 15_000): Promise<unknown> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, { signal: ctrl.signal });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

// info 归一 claude-plugins.dev 结果
function normalizeClaudePlugins(raw: unknown): MarketSkill[] {
  const arr = (raw as { skills?: unknown[] })?.skills;
  if (!Array.isArray(arr)) return [];
  return arr.map((item) => {
    const s = item as { id?: string; name?: string; description?: string; version?: string; author?: string; repo?: { owner?: string; name?: string } };
    const owner = s.repo?.owner || '';
    const repo = s.repo?.name || s.id || '';
    return {
      slug: s.id || `${owner}/${repo}`,
      name: s.name || repo,
      description: s.description || '',
      version: s.version || '',
      author: s.author || owner,
      source: 'claude-plugins' as const,
      installIdentifier: `${owner}/${repo}`,
    };
  });
}

// info 归一 skills.sh 结果
function normalizeSkillsSh(raw: unknown): MarketSkill[] {
  const arr = raw as unknown[];
  if (!Array.isArray(arr)) return [];
  return arr.map((item) => {
    const s = item as { id?: string; name?: string; repo?: { owner?: string; name?: string }; skill?: string };
    const owner = s.repo?.owner || '';
    const repo = s.repo?.name || '';
    const skill = s.skill || '';
    return {
      slug: s.id || `${owner}/${repo}/${skill}`,
      name: s.name || skill || repo,
      description: '',
      version: '',
      author: owner,
      source: 'skills.sh' as const,
      installIdentifier: skill ? `${owner}/${repo}/${skill}` : `${owner}/${repo}`,
    };
  });
}

// info 归一 clawhub 结果(走 ClawHub CLI 已有,此处简化为空数组占位,实际由前端原有 useSkillSearch 补充)
// info clawhub 由独立 IPC(OpenClawSkillsSearch)提供,本函数返回空,三源由前端组合
function normalizeClawhubPlaceholder(): MarketSkill[] {
  return [];
}

// info 三源并发搜索
export async function skillManagerSearchHandler({
  requestBody,
}: {
  requestBody: { body: { query: string } };
}): Promise<{ data: unknown }> {
  const query = requestBody.body.query?.trim();
  if (!query) {
    return { data: { success: true, results: [] } };
  }

  // info 命中缓存直接返回（避免 skills.sh 429）
  const cached = searchCache.get(query);
  if (cached && cached.expireAt > Date.now()) {
    return { data: cached.result };
  }

  // info 三源并发拉取,任一失败不影响其他
  const [claudePluginsRes, skillsShRes] = await Promise.allSettled([
    fetchJson(`https://claude-plugins.dev/api/skills?q=${encodeURIComponent(query)}&limit=20`).then(normalizeClaudePlugins),
    fetchJson(`https://skills.sh/api/search?q=${encodeURIComponent(query)}&limit=20`).then(normalizeSkillsSh),
  ]);

  const claudePlugins = claudePluginsRes.status === 'fulfilled' ? claudePluginsRes.value : [];
  const skillsSh = skillsShRes.status === 'fulfilled' ? skillsShRes.value : [];
  const clawhub = normalizeClawhubPlaceholder();

  if (claudePluginsRes.status === 'rejected') {
    aiLogger.warn(`[SkillSearch] claude-plugins 拉取失败: ${String(claudePluginsRes.reason)}`);
  }
  if (skillsShRes.status === 'rejected') {
    aiLogger.warn(`[SkillSearch] skills.sh 拉取失败: ${String(skillsShRes.reason)}`);
  }

  // info 合并 + 按 name 去重(首结果胜出)
  const seen = new Set<string>();
  const merged: MarketSkill[] = [];
  for (const skill of [...claudePlugins, ...skillsSh, ...clawhub]) {
    const key = skill.name.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    merged.push(skill);
  }

  const result = { success: true as const, results: merged };
  // info 写入缓存（30 秒 TTL），相同 query 短时间内复用，避免 skills.sh 429
  searchCache.set(query, { result, expireAt: Date.now() + CACHE_TTL_MS });
  // info 缓存条目超过 50 个时清理已过期项，避免内存膨胀
  if (searchCache.size > 50) {
    const now = Date.now();
    for (const [key, entry] of searchCache) {
      if (entry.expireAt <= now) {
        searchCache.delete(key);
      }
    }
  }

  return { data: result };
}

