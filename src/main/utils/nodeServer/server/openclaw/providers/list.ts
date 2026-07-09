import { getProviderService } from '../../../../openclaw/services/providers/provider-service';

/** 获取 Provider 列表（本地 providerService 读取，与 YuanX 一致） */
export default async function () {
  try {
    const providerService = getProviderService();
    const providers = await providerService.listLegacyProvidersWithKeyInfo();
    return providers;
  } catch {
    return [];
  }
}
