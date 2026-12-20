// info Skill 市场双源并发搜索
// info 拉 claude-plugins.dev / skills.sh,归一去重后返回
// info clawhub 由独立 IPC(OpenClawSkillsSearch)提供,前端侧组合

import { deadline } from '@deepseek-ai/dsh-timeout';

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

// info 统一搜索结果(与前端 MarketplaceSkill 一致)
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
  const requestDeadline = deadline(undefined, timeoutMs, 'SKILL_SEARCH_TIMEOUT');
  try {
    const res = await fetch(url, { signal: requestDeadline.signal });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.json();
  } finally {
    requestDeadline[Symbol.dispose]();
  }
}

// info 归一 claude-plugins.dev 结果
// info 当前 API 形状：repo 信息在 metadata 下（repoOwner/repoName/directoryPath）
function normalizeClaudePlugins(raw: unknown): MarketSkill[] {
  const arr = (raw as { skills?: unknown[] })?.skills;
  if (!Array.isArray(arr)) return [];
  const mapped = arr.map((item): MarketSkill | null => {
    const s = item as {
      id?: string;
      name?: string;
      description?: string;
      version?: string;
      author?: string;
      metadata?: { repoOwner?: string; repoName?: string; directoryPath?: string };
    };
    const owner = s.metadata?.repoOwner || '';
    const repo = s.metadata?.repoName || '';
    // info 缺 owner/repo 的条目无法满足安装端 owner/repo[/path] 校验，直接丢弃
    if (!owner || !repo) return null;
    const directoryPath = s.metadata?.directoryPath || '';
    return {
      slug: s.id || `${owner}/${repo}`,
      name: s.name || repo,
      description: s.description || '',
      version: s.version || '',
      author: s.author || owner,
      source: 'claude-plugins' as const,
      // info 安装标识 owner/repo[/path]，path 为仓库内 skill 子目录
      installIdentifier: directoryPath ? `${owner}/${repo}/${directoryPath}` : `${owner}/${repo}`,
    };
  });
  return mapped.filter((skill): skill is MarketSkill => skill !== null);
}

// info 归一 skills.sh 结果
// info 当前 API 形状：扁平结构 { id: "owner/repo/skill", source: "owner/repo", skillId, name }
function normalizeSkillsSh(raw: unknown): MarketSkill[] {
  const arr = (raw as { skills?: unknown[] })?.skills;
  if (!Array.isArray(arr)) return [];
  const mapped = arr.map((item): MarketSkill | null => {
    const s = item as { id?: string; source?: string; skillId?: string; name?: string };
    // info owner/repo 取自 source（缺省时从 id 前两段兜底）
    const ownerRepo = s.source || (s.id ? s.id.split('/').slice(0, 2).join('/') : '');
    const parts = ownerRepo.split('/').filter(Boolean);
    // info 不足 owner/repo 两段的条目无法满足安装端校验，直接丢弃
    if (parts.length < 2) return null;
    const skillName = s.skillId || '';
    return {
      slug: s.id || (skillName ? `${ownerRepo}/${skillName}` : ownerRepo),
      name: s.name || skillName || parts[1] || '',
      description: '',
      version: '',
      author: parts[0] || '',
      source: 'skills.sh' as const,
      // info 安装标识 owner/repo[/skill]，安装端按此格式解析
      installIdentifier: skillName ? `${ownerRepo}/${skillName}` : ownerRepo,
    };
  });
  return mapped.filter((skill): skill is MarketSkill => skill !== null);
}

// info 双源并发搜索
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

  // info 双源并发拉取,任一失败不影响其他
  const [claudePluginsRes, skillsShRes] = await Promise.allSettled([
    fetchJson(`https://claude-plugins.dev/api/skills?q=${encodeURIComponent(query)}&limit=20`).then(normalizeClaudePlugins),
    fetchJson(`https://skills.sh/api/search?q=${encodeURIComponent(query)}&limit=20`).then(normalizeSkillsSh),
  ]);

  const claudePlugins = claudePluginsRes.status === 'fulfilled' ? claudePluginsRes.value : [];
  const skillsSh = skillsShRes.status === 'fulfilled' ? skillsShRes.value : [];

  if (claudePluginsRes.status === 'rejected') {
    aiLogger.warn(`[SkillSearch] claude-plugins 拉取失败: ${String(claudePluginsRes.reason)}`);
  }
  if (skillsShRes.status === 'rejected') {
    aiLogger.warn(`[SkillSearch] skills.sh 拉取失败: ${String(skillsShRes.reason)}`);
  }

  // info 合并 + 按 name 去重(首结果胜出)
  const seen = new Set<string>();
  const merged: MarketSkill[] = [];
  for (const skill of [...claudePlugins, ...skillsSh]) {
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

