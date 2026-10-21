// info MiniMax Code 配置 builder：config.yaml custom_provider 表原位改写（保留用户注释与键顺序）
// info 受管内容：custom_provider.<供应商键> 一项 + defaultModel 单值；其余段落原样保留

import { parseDocument, type Document, isMap, isScalar } from 'yaml';

import {
  MINIMAX_DEFAULT_MODEL_KEY,
  MINIMAX_DEFAULT_MODEL_REF_PREFIX,
  MINIMAX_PROVIDER_TABLE_KEY,
  YUNA_PROVIDER_PREFIX,
} from '../constants';
import { formatApiHost, providerKey, withoutTrailingApiVersion } from '../configRender';
import type { CliConfigWriteFile } from '../../../../../shared/types/codeCli';
import type { BuildConfigContext, ExistingContent } from './context';

// info MiniMax Code custom_provider.<键>.api 合法取值（缺省 anthropic-messages）
export type MinimaxApi = 'anthropic-messages' | 'openai-completions' | 'openai-responses';

/** 按供应商协议推导 MiniMax api 字段（非 anthropic/responses 一律走 openai-completions） */
export function resolveMinimaxApi(protocol: string | undefined): MinimaxApi {
  switch (protocol) {
    case 'anthropic-messages':
      return 'anthropic-messages';
    case 'openai-responses':
      return 'openai-responses';
    default:
      return 'openai-completions';
  }
}

/** 按 api 类型归一化 baseUrl：anthropic 协议由 CLI 自行拼接版本段，其余需完整 /v1 端点 */
export function minimaxBaseUrl(api: MinimaxApi, rawBaseUrl: string): string {
  return api === 'anthropic-messages'
    ? withoutTrailingApiVersion(formatApiHost(rawBaseUrl, false))
    : formatApiHost(rawBaseUrl);
}

/** 读取 custom_provider 表（缺失或非映射返回 null） */
function readProviderTable(document: Document): unknown {
  return document.getIn([MINIMAX_PROVIDER_TABLE_KEY]);
}

/** 找出第一个平台受管供应商键（无命中返回 undefined） */
export function findManagedMinimaxProviderKey(document: Document): string | undefined {
  const table = readProviderTable(document);
  if (!isMap(table)) return undefined;
  for (const item of table.items) {
    const key = isScalar(item.key) ? String(item.key.value) : '';
    if (key.startsWith(YUNA_PROVIDER_PREFIX)) return key;
  }
  return undefined;
}

/**
 * 循环删除全部平台受管供应商条目（历史切换可能残留多项）。
 * 返回被删除的键列表，供清理侧判断 defaultModel 是否需要一并移除。
 */
export function deleteManagedMinimaxProviders(document: Document): string[] {
  const deletedKeys: string[] = [];
  let key = findManagedMinimaxProviderKey(document);
  while (key) {
    document.deleteIn([MINIMAX_PROVIDER_TABLE_KEY, key]);
    deletedKeys.push(key);
    key = findManagedMinimaxProviderKey(document);
  }
  return deletedKeys;
}

/** 解析 yaml 文本为文档（语法错误抛错，由写盘前校验兜底拦截） */
export function parseMinimaxDocument(text: string): Document {
  const document = parseDocument(text);
  const error = document.errors[0];
  if (error) throw error;
  return document;
}

/**
 * 构建 MiniMax Code 配置写文件列表：
 * - 先清空全部受管供应商条目，再写入当前供应商（避免历史键残留）
 * - defaultModel 指向 `custom_provider:<供应商键>/<模型 id>`
 * - 磁盘已有配置的注释与键顺序保持不动
 */
export function buildMinimaxFiles(
  ctx: BuildConfigContext,
  existing: ExistingContent,
): CliConfigWriteFile[] {
  const { resolved, apiProtocol, providerName } = ctx;
  const api = resolveMinimaxApi(apiProtocol);
  const key = providerKey(providerName);
  const document = parseMinimaxDocument(existing['minimax-config'] ?? '');

  deleteManagedMinimaxProviders(document);
  document.setIn(
    [MINIMAX_PROVIDER_TABLE_KEY, key],
    document.createNode({
      api,
      name: key.slice(YUNA_PROVIDER_PREFIX.length),
      options: {
        apiKey: resolved.apiKey,
        baseURL: minimaxBaseUrl(api, resolved.baseUrl),
      },
      models: { [resolved.model]: {} },
    }),
  );
  document.set(
    MINIMAX_DEFAULT_MODEL_KEY,
    `${MINIMAX_DEFAULT_MODEL_REF_PREFIX}${key}/${resolved.model}`,
  );
  return [{ target: 'minimax-config', content: document.toString() }];
}
