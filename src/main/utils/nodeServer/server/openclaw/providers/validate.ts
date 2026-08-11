import { getProviderConfig } from '../../../../openclaw/utils/provider-registry';
import { validateApiKeyWithProvider } from '../../../../openclaw/services/providers/provider-validation';
import { getProviderService } from '../../../../openclaw/services/providers/provider-service';
import type { LogicFuncProps } from '../../../router';

interface ValidateRequestBody {
  providerId: string;
  apiKey?: string;
  options?: {
    baseUrl?: string;
    apiProtocol?: string;
    modelId?: string;
  };
}

/** 验证 Provider API Key（与 YuanX /api/providers/validate 一致） */
async function validateProvider({
  requestBody,
}: LogicFuncProps<ValidateRequestBody, unknown>) {
  const { providerId, apiKey, options } = requestBody.body || {};

  if (!providerId) {
    return { valid: false, error: 'providerId is required' };
  }

  try {
    const providerService = getProviderService();
    const provider = await providerService.getLegacyProvider(providerId);
    const providerType = provider?.type || providerId;
    const effectiveApiKey = apiKey?.trim() || await providerService.getLegacyProviderApiKey(providerId);
    if (!effectiveApiKey) {
      return { valid: false, error: 'API Key 未配置' };
    }
    const registryBaseUrl = getProviderConfig(providerType)?.baseUrl;
    const resolvedBaseUrl = options?.baseUrl || provider?.baseUrl || registryBaseUrl;
    const resolvedProtocol = options?.apiProtocol || provider?.apiProtocol;

    const result = await validateApiKeyWithProvider(providerType, effectiveApiKey, {
      baseUrl: resolvedBaseUrl,
      apiProtocol: resolvedProtocol,
      modelId: options?.modelId,
    });

    return result;
  } catch (error) {
    return { valid: false, error: String(error) };
  }
}

export default validateProvider;
