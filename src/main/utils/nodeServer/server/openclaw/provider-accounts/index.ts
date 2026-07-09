import { getProviderService } from '../../../../openclaw/services/providers/provider-service';
import { syncSavedProviderToRuntime } from '../../../../openclaw/services/providers/provider-runtime-sync';
import { providerAccountToConfig } from '../../../../openclaw/services/providers/provider-store';
import { getGatewayManager } from '../instance';
import type { LogicFuncProps } from '../../../router';
import type { ProviderAccount } from '../../../../openclaw/shared/providers/types';

/** Provider 账户管理（本地 providerService 读写，与 YuanX 一致） */
export default async function ({ requestBody }: LogicFuncProps<Record<string, unknown>, unknown>) {
  try {
    const providerService = getProviderService();
    const manager = getGatewayManager();
    const method = requestBody.method?.toUpperCase();

    if (method === 'POST') {
      const body = (requestBody.body || {}) as { account?: ProviderAccount; apiKey?: string };
      if (!body.account) {
        return { success: false, error: '缺少 account 参数' };
      }
      const account = await providerService.createAccount(body.account, body.apiKey);
      await syncSavedProviderToRuntime(providerAccountToConfig(account), body.apiKey, manager);
      return { success: true, account };
    }

    const accounts = await providerService.listAccounts();
    return accounts;
  } catch (error) {
    return { success: false, error: String(error) };
  }
}
