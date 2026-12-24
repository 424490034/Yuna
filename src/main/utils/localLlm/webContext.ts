/**
 * 联网搜索预搜索上下文构建：把搜索引擎返回的结果摘要整理为模型可读参考资料块。
 */
import { searchWeb } from './webTools';
import { readWebSettings } from './webSettingsStore';
import type { WebSearchResult } from '../../../shared/localLlm/web';

// 预搜索结果（context 为可直接拼进提示词的参考资料块；失败时给出 error 供提示用户）
export interface WebContextBuildResult {
  context: string | null;
  sources: Array<{ title: string; url: string }>;
  error?: string;
}

// 把检索结果格式化为中文参考资料块
export function formatWebContextBlock(query: string, results: WebSearchResult[]): string {
  const lines = results.slice(0, 5).map(
    (r, i) => `${i + 1}. 标题：${r.title || r.url}\n   链接：${r.url}\n   摘要：${r.snippet || '（无摘要）'}`,
  );
  if (lines.length === 0) {
    return `【联网搜索】关键词「${query}」未检索到网页结果。请基于已有知识回答，并如实说明本次未搜到参考资料。`;
  }
  return [
    `【联网搜索参考资料】以下是针对用户最新提问检索到的网页信息（请优先结合时效性资料回答，必要时在回答中注明来源链接）：`,
    ...lines,
  ].join('\n');
}

// 构建一次预搜索上下文（空 query 直接返回空；搜索失败不阻断模型对话但返回 error 并在上下文说明）
export async function buildWebContext(
  configDir: string,
  query: string,
  fetchImpl?: typeof fetch,
): Promise<WebContextBuildResult> {
  const q = query.replace(/\s+/g, ' ').trim().slice(0, 240);
  if (!q) return { context: null, sources: [] };
  const settings = await readWebSettings(configDir);
  const braveKey = settings.braveKey || process.env.BRAVE_SEARCH_API_KEY || null;
  if (settings.provider === 'brave' && !braveKey) {
    return {
      context: null,
      sources: [],
      error: '已选择 Brave 搜索但未配置 API Key，请在逆向设置的网页工具里填写 Brave API Key 或切换搜索引擎',
    };
  }
  try {
    const results = await searchWeb(q, 5, {
      settings: () => settings,
      braveKey: () => braveKey,
      ...(fetchImpl ? { fetch: fetchImpl } : {}),
    });
    return {
      context: formatWebContextBlock(q, results),
      sources: results.slice(0, 5).map((r) => ({ title: r.title || r.url, url: r.url })),
    };
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error);
    return {
      context: `【联网搜索提示】本次联网检索未成功（原因：${msg}）。请基于已有知识回答，并如实告诉用户当前未能获取联网结果。`,
      sources: [],
      error: msg,
    };
  }
}
