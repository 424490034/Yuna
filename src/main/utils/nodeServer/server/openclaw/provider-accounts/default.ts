import { getProviderService } from '../../../../openclaw/services/providers/provider-service';
import { syncDefaultProviderToRuntime } from '../../../../openclaw/services/providers/provider-runtime-sync';
import { getGatewayManager } from '../instance';
import type { LogicFuncProps } from '../../../router';

/** 获取/设置默认 Provider（本地 providerService 读写，与 YuanX 一致） */
async function getDefaultProvider({ requestBody }: LogicFuncProps<Record<string, unknown>, unknown>) {
  try {
    const providerService = getProviderService();
    const manager = getGatewayManager();
    const method = requestBody.method?.toUpperCase();

    if (method === 'PUT') {
      const body = (requestBody.body || {}) as { accountId?: string };
      if (!body.accountId) {
        return { success: false, error: '缺少 accountId 参数' };
      }
      const currentDefault = await providerService.getDefaultAccountId();
      if (currentDefault === body.accountId) {
        return { success: true, noChange: true };
      }
      await providerService.setDefaultAccount(body.accountId);
      await syncDefaultProviderToRuntime(body.accountId, manager);
      return { success: true };
    }

    const accountId = await providerService.getDefaultAccountId();
    return { accountId: accountId ?? null };
  } catch (error) {
    return { success: false, error: String(error) };
  }
}

export default getDefaultProvider;
