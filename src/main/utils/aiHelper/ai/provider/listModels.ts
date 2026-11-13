// info Provider 模型列表拉取服务
// info 根据 apiProtocol 分发到对应厂商的模型列表端点，统一解析为 { id, name? } 格式
// info Gemini（nextPageToken）与 Anthropic（has_more/last_id）自动翻页，合并时按 id 去重

import { aiLogger } from '../../../logger';
import { buildHeaders, buildModelsUrl, readNextPageToken } from './listModelsRequest';
import { parseModelList } from './listModelsParse';
import type { ListModelsConfig, ModelListItem } from './listModelsTypes';

// info 分页拉取的最大页数（防止异常游标导致无限翻页）
export const MAX_MODEL_LIST_PAGES = 50;

// info 对外保留类型与解析入口
export type { ApiProtocol, ListModelsConfig, ModelListItem } from './listModelsTypes';
export { parseModelList } from './listModelsParse';

// info 解析单页响应 JSON，解析失败抛出可读错误
async function readPageJson(response: Response): Promise<unknown> {
  try {
    return await response.json();
  } catch (parseError) {
    throw new Error(
      `响应 JSON 解析失败: ${parseError instanceof Error ? parseError.message : String(parseError)}`,
    );
  }
}

// info 发起单页请求并校验 HTTP 状态
async function fetchModelsPage(
  config: ListModelsConfig,
  pageToken: string | undefined,
  abortSignal: AbortSignal | undefined,
): Promise<Response> {
  const doFetch = config.fetchImpl ?? fetch;
  const response = await doFetch(buildModelsUrl(config, pageToken), {
    method: 'GET',
    headers: buildHeaders(config),
    signal: abortSignal,
  });

  // info 认证错误（401/403）：API Key 无效或权限不足
  if (response.status === 401 || response.status === 403) {
    const errorBody = await response.text().catch(() => '');
    throw new Error(
      `认证失败 (${response.status}): ${errorBody || response.statusText}`,
    );
  }

  // info 其他 HTTP 错误
  if (!response.ok) {
    const errorBody = await response.text().catch(() => '');
    throw new Error(
      `listModels 请求失败: ${response.status} ${response.statusText}${errorBody ? ` - ${errorBody}` : ''}`,
    );
  }

  return response;
}

// info 拉取 provider 可用模型列表（按游标翻页直至末页）
// info 失败时抛出 Error，调用方可通过 try/catch 区分网络/认证/解析错误
export async function listModels(
  config: ListModelsConfig,
  abortSignal?: AbortSignal,
): Promise<ModelListItem[]> {
  const vendorLabel = config.vendorId || config.apiProtocol;
  const models: ModelListItem[] = [];
  const seenIds = new Set<string>();
  const seenTokens = new Set<string>();
  let pageToken: string | undefined;

  try {
    for (let page = 0; page < MAX_MODEL_LIST_PAGES; page += 1) {
      const response = await fetchModelsPage(config, pageToken, abortSignal);
      const raw = await readPageJson(response);

      for (const model of parseModelList(raw, config.apiProtocol)) {
        if (seenIds.has(model.id)) {
          continue;
        }
        seenIds.add(model.id);
        models.push(model);
      }

      const nextToken = readNextPageToken(raw, config.apiProtocol);
      // info 无下一页或游标重复时结束，避免服务端异常导致死循环
      if (!nextToken || seenTokens.has(nextToken)) {
        break;
      }
      seenTokens.add(nextToken);
      pageToken = nextToken;
    }

    aiLogger.info(
      `[listModels] ${vendorLabel} 拉取成功，共 ${models.length} 个模型`,
    );

    return models;
  } catch (error) {
    // info 网络错误（fetch 抛出 TypeError 等）
    const errorMsg = error instanceof Error ? error.message : String(error);

    aiLogger.error(
      `[listModels] ${vendorLabel} 拉取失败: ${errorMsg}`,
    );

    throw error;
  }
}
