import { getProviderService } from '../../../../openclaw/services/providers/provider-service';
import type { LogicFuncProps } from '../../../router';

/** 获取单个 Provider 详情或 API Key（本地 providerService 读取，与 YuanX 一致） */
async function getProviderDetail({ requestBody }: LogicFuncProps<Record<string, unknown>, unknown>) {
  const body = (requestBody.body || requestBody.query || {}) as Record<string, unknown>;
  const { providerId, action } = body;

  if (typeof providerId !== 'string' || !providerId.trim()) {
    return null;
  }

  try {
    const providerService = getProviderService();

    /* 支持 getApiKey 操作（与 YuanX /api/providers/:id/api-key 一致） */
    if (action === 'getApiKey') {
      const apiKey = await providerService.getLegacyProviderApiKey(providerId.trim());
      return { apiKey };
    }

    const provider = await providerService.getLegacyProvider(providerId.trim());
    return provider || null;
  } catch {
    return null;
  }
}

export default getProviderDetail;
