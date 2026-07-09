/**
 * Provider 统一快照接口
 * 一次返回 accounts + vendors + defaultId
 * 替代前端 3 个独立请求拼接的模式
 */
import type { LogicFuncProps } from '../../../router';
import { getProviderService } from '../../../../openclaw/services/providers/provider-service';
import OpenClawProvidersVendorsFunc from './vendors';

/* 快照响应结构 */
interface ProviderSnapshotResponse {
  accounts: unknown[];
  statuses: unknown[];
  vendors: unknown[];
  defaultAccountId: string | null;
}

/* 获取 Provider 统一快照 */
export default async function providerSnapshotHandler({
  requestBody,
}: LogicFuncProps<Record<string, unknown>, unknown>): Promise<{
  success: boolean;
  data?: ProviderSnapshotResponse;
  error?: string;
}> {
  const method = String(
    requestBody.method || requestBody.body?.method || 'GET',
  ).toUpperCase();
  if (method !== 'GET') {
    return { success: false, error: '仅支持 GET 方法' };
  }

  try {
    const providerService = getProviderService();
    if (!providerService) {
      return { success: false, error: 'Provider 服务未初始化' };
    }

    /* 并行获取所有数据 */
    const [accounts, statuses, vendors, defaultAccountId] = await Promise.all([
      providerService.listAccounts(),
      providerService.listLegacyProvidersWithKeyInfo(),
      OpenClawProvidersVendorsFunc(),
      providerService.getDefaultAccountId(),
    ]);

    return {
      success: true,
      data: {
        accounts: Array.isArray(accounts) ? accounts : [],
        statuses: Array.isArray(statuses) ? statuses : [],
        vendors: Array.isArray(vendors) ? vendors : [],
        defaultAccountId:
          typeof defaultAccountId === 'string' ? defaultAccountId : null,
      },
    };
  } catch (error) {
    return {
      success: false,
      error: error instanceof Error ? error.message : String(error),
    };
  }
}
