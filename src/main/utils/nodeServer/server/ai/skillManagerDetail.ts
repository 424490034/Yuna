// info 技能市场详情：按源拉取远程 README/长描述，失败降级基础字段（不阻塞抽屉打开）
// info clawhub：GET {base}/api/v1/skills/{slug}（15s 超时），响应含 readme/description/summary 时返回
// info claude-plugins / skills.sh：现有公开 API 无详情长文端点，直接降级（readmeSource 'none'）
// info 兜底：所有远程失败路径均返回入参回显的基础字段，ok 恒为 true，前端以 readmeSource 区分展示

import { aiLogger } from '../../../../utils/logger';

// info 技能市场来源
type SkillMarketSource = 'clawhub' | 'claude-plugins' | 'skills.sh';

// info README 来源标记
type ReadmeSource = 'remote' | 'none';

// info 技能市场详情结构（与前端市场卡片详情一致）
export interface MarketSkillDetail {
  slug: string;
  name: string;
  description: string;
  version: string;
  author?: string;
  source: SkillMarketSource;
  readme?: string;
  readmeSource: ReadmeSource;
}

// info 详情请求体
interface DetailRequestBody {
  source: SkillMarketSource;
  slug?: string;
  installIdentifier: string;
  name?: string;
  description?: string;
  version?: string;
  author?: string;
}

// info clawhub 市场 API 基址（与 ClawHub 网关同值；该常量未导出，故此处本地定义）
const CLAWHUB_MARKETPLACE_API_BASE_URL = 'https://clawhub.ai';
// info 详情请求超时（毫秒）
const DETAIL_FETCH_TIMEOUT_MS = 15_000;

// info 带超时的 JSON 拉取
async function fetchJson(url: string, timeoutMs = DETAIL_FETCH_TIMEOUT_MS): Promise<unknown> {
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

// info 从远程响应中取首个非空字符串字段（兼容扁平与嵌套 skill 结构）
function pickRemoteText(raw: unknown, keys: string[]): string | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const root = raw as Record<string, unknown>;
  const nested =
    root.skill && typeof root.skill === 'object'
      ? (root.skill as Record<string, unknown>)
      : undefined;
  // info 依次检查根字段与嵌套字段，命中即返回
  for (const container of [root, nested]) {
    if (!container) continue;
    for (const key of keys) {
      const value = container[key];
      if (typeof value === 'string' && value.trim()) {
        return value.trim();
      }
    }
  }
  return undefined;
}

// info 技能市场详情 handler
export async function skillManagerDetailHandler({
  requestBody,
}: {
  requestBody: { body: DetailRequestBody };
}): Promise<{ data: { ok: true; detail: MarketSkillDetail } }> {
  const body = requestBody.body;
  // info slug 缺省时回落到安装标识
  const slug = body.slug?.trim() || body.installIdentifier.trim();
  // info 基础字段优先回显入参，前端已持有市场卡片数据
  const detail: MarketSkillDetail = {
    slug,
    name: body.name?.trim() || slug,
    description: body.description?.trim() || '',
    version: body.version?.trim() || '',
    author: body.author?.trim() || undefined,
    source: body.source,
    readmeSource: 'none',
  };

  // info 仅 clawhub 提供公开详情端点；claude-plugins/skills.sh 无长文端点，
  // info 且不臆造第三方 raw 拉取，避免额外网络依赖与不确定结果，直接降级
  if (body.source !== 'clawhub' || !slug) {
    return { data: { ok: true, detail } };
  }

  try {
    const url = `${CLAWHUB_MARKETPLACE_API_BASE_URL}/api/v1/skills/${encodeURIComponent(slug)}`;
    const raw = await fetchJson(url);
    // info 远程描述有值时覆盖卡片描述
    const remoteDescription = pickRemoteText(raw, ['description', 'summary']);
    if (remoteDescription) detail.description = remoteDescription;
    // info 远程正文按 readme/description/summary 顺序取首个非空字符串
    const remoteReadme = pickRemoteText(raw, [
      'readme',
      'readmeMarkdown',
      'description',
      'summary',
    ]);
    if (remoteReadme) {
      detail.readme = remoteReadme;
      detail.readmeSource = 'remote';
    }
    return { data: { ok: true, detail } };
  } catch (error) {
    // info 远程异常统一降级，保证抽屉正常打开
    aiLogger.warn(`[SkillDetail] clawhub 详情拉取失败，降级基础字段: ${String(error)}`);
    return { data: { ok: true, detail } };
  }
}
