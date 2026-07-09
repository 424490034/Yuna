import { resolveZhipuBaseUrl } from '../../ai/config/modelProviders';

const ZHIPU_STANDARD_BASE_URL = resolveZhipuBaseUrl('cn');
const ZHIPU_CODING_BASE_URL = resolveZhipuBaseUrl('coding-cn');

function normalizeBaseUrl(baseUrl: string | undefined): string | undefined {
  const trimmed = baseUrl?.trim();
  if (!trimmed) {
    return undefined;
  }
  return trimmed.replace(/\/+$/, '');
}

function normalizeModelId(modelId: string): string {
  return modelId.trim().toLowerCase();
}

export function isZhipuVendor(vendorId: string | undefined): boolean {
  return vendorId === 'zai' || vendorId === 'zhipu';
}

export function isZhipuCodingModel(modelId: string): boolean {
  const normalized = normalizeModelId(modelId);
  return (
    normalized === 'glm-5' ||
    normalized === 'glm-5.1' ||
    normalized === 'glm-5-turbo' ||
    normalized.startsWith('glm-5-') ||
    normalized.startsWith('glm-5.')
  );
}

export function normalizeZhipuBaseUrl(params: {
  vendorId?: string;
  modelId: string;
  accountBaseUrl?: string;
  defaultBaseUrl?: string;
}): string {
  const accountBaseUrl = normalizeBaseUrl(params.accountBaseUrl);
  const defaultBaseUrl = normalizeBaseUrl(params.defaultBaseUrl);

  if (!isZhipuVendor(params.vendorId)) {
    return accountBaseUrl || defaultBaseUrl || '';
  }

  const codingModel = isZhipuCodingModel(params.modelId);

  if (!accountBaseUrl) {
    if (codingModel) {
      return ZHIPU_CODING_BASE_URL;
    }
    return defaultBaseUrl || ZHIPU_STANDARD_BASE_URL;
  }

  const isCodingEndpoint = accountBaseUrl.includes('/api/coding/paas/');
  if (codingModel) {
    return isCodingEndpoint ? accountBaseUrl : ZHIPU_CODING_BASE_URL;
  }

  if (isCodingEndpoint) {
    return defaultBaseUrl || ZHIPU_STANDARD_BASE_URL;
  }

  return accountBaseUrl;
}
