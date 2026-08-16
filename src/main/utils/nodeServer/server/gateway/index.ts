// info API 网关管理入口 — 提供 API Key / 模型别名 / 用量统计的 IPC 管理接口
// info 注意：对外协议的 OpenAI /v1/chat/completions、/v1/responses、/v1/messages
// info 端点由 aiRuntime/gateway 的真实链路提供（见 src/main/utils/aiRuntime/gateway/routes），
// info 本文件此前携带的占位 handler（gatewayChatCompletions/gatewayMessages/gatewayResponses）
// info 无任何调用方且仅输出 mock 响应，已删除（死代码清理）
import { apiKeyManager } from './ApiKeyManager';
import { modelAliasResolver } from './ModelAliasResolver';
import { usageTracker } from './UsageTracker';
import type {
  ApiKeyCreateInput,
  ModelAliasInput,
  TimeRange,
} from './types';
import { aiLogger } from '../../../logger';

// info API Key 列表
export const apiKeyList = async (): Promise<{
  success: boolean;
  keys: unknown[];
  error?: string;
}> => {
  try {
    const keys = apiKeyManager.list();
    return { success: true, keys };
  } catch (e) {
    aiLogger.error('API Key 列表查询失败', e);
    return { success: false, keys: [], error: String(e) };
  }
};

// info API Key 创建
export const apiKeyCreate = async (params: {
  data: ApiKeyCreateInput;
}): Promise<{
  success: boolean;
  result?: { keyId: string; rawKey: string; name: string };
  error?: string;
}> => {
  try {
    const result = apiKeyManager.create(params.data);
    return { success: true, result };
  } catch (e) {
    aiLogger.error('API Key 创建失败', e);
    return { success: false, error: String(e) };
  }
};

// info API Key 吊销
export const apiKeyRevoke = async (params: {
  data: { keyId: string };
}): Promise<{ success: boolean; error?: string }> => {
  try {
    apiKeyManager.revoke(params.data.keyId);
    return { success: true };
  } catch (e) {
    aiLogger.error('API Key 吊销失败', e);
    return { success: false, error: String(e) };
  }
};

// info 模型别名列表
export const modelAliasList = async (): Promise<{
  success: boolean;
  aliases: unknown[];
  error?: string;
}> => {
  try {
    const aliases = await modelAliasResolver.list();
    return { success: true, aliases };
  } catch (e) {
    aiLogger.error('模型别名列表查询失败', e);
    return { success: false, aliases: [], error: String(e) };
  }
};

// info 模型别名创建/更新
export const modelAliasUpsert = async (params: {
  data: ModelAliasInput;
}): Promise<{ success: boolean; error?: string }> => {
  try {
    await modelAliasResolver.upsert(params.data);
    return { success: true };
  } catch (e) {
    aiLogger.error('模型别名保存失败', e);
    return { success: false, error: String(e) };
  }
};

// info 模型别名删除
export const modelAliasDelete = async (params: {
  data: { externalModel: string };
}): Promise<{ success: boolean; error?: string }> => {
  try {
    await modelAliasResolver.remove(params.data.externalModel);
    return { success: true };
  } catch (e) {
    aiLogger.error('模型别名删除失败', e);
    return { success: false, error: String(e) };
  }
};

// info 用量统计查询
export const usageQuery = async (params: {
  data: { keyId?: string; model?: string; start: number; end: number };
}): Promise<{
  success: boolean;
  summary?: unknown;
  error?: string;
}> => {
  try {
    const range: TimeRange = {
      start: params.data.start,
      end: params.data.end,
    };

    let summary;
    if (params.data.keyId) {
      summary = await usageTracker.queryByKey(params.data.keyId, range);
    } else if (params.data.model) {
      summary = await usageTracker.queryByModel(params.data.model, range);
    } else {
      return { success: false, error: '请指定 keyId 或 model' };
    }

    return { success: true, summary };
  } catch (e) {
    aiLogger.error('用量统计查询失败', e);
    return { success: false, error: String(e) };
  }
};
