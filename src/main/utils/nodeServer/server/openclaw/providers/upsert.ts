import { getProviderService } from '../../../../openclaw/services/providers/provider-service';
import { syncSavedProviderToRuntime, syncUpdatedProviderToRuntime } from '../../../../openclaw/services/providers/provider-runtime-sync';
import { providerAccountToConfig } from '../../../../openclaw/services/providers/provider-store';
import { getGatewayManager } from '../instance';
import type { LogicFuncProps } from '../../../router';
import type { ProviderAccount } from '../../../../openclaw/shared/providers/types';
import type { ProviderConfig } from '../../../../openclaw/utils/secure-storage';

/** 创建或更新 Provider（本地 providerService 写入 + 同步运行时，与 YuanX 一致） */
export default async function ({ requestBody }: LogicFuncProps<Record<string, unknown>, unknown>) {
  try {
    const body = (requestBody.body || {}) as {
      providerId?: string;
      account?: ProviderAccount;
      apiKey?: string;
      updates?: Partial<ProviderAccount>;
      config?: ProviderConfig;
    };
    const providerService = getProviderService();
    const manager = getGatewayManager();
    if (body.account) {
      const account = await providerService.createAccount(body.account, body.apiKey);
      await syncSavedProviderToRuntime(providerAccountToConfig(account), body.apiKey, manager);
      return { success: true, account };
    }
    if (body.providerId && body.updates) {
      const nextAccount = await providerService.updateAccount(body.providerId, body.updates, body.apiKey);
      await syncUpdatedProviderToRuntime(providerAccountToConfig(nextAccount), body.apiKey, manager);
      return { success: true, account: nextAccount };
    }
    if (body.config) {
      await providerService.saveLegacyProvider(body.config);
      return { success: true };
    }
    return { success: false, error: '缺少必要参数' };
  } catch (error) {
    return { success: false, error: String(error) };
  }
}
