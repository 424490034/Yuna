// info 网关模型地址解析缓存 — 复用 SharedCache 缩短请求路径上的账户/密钥查询
import {
  getOrCreateCache,
  type SharedCache,
} from '../../../nodeServer/server/gateway/SharedCache';
import {
  resolveGatewayModelAddress,
  type ResolvedGatewayModelAddress,
} from './models';

// info 缓存有效期（毫秒）：provider/密钥变更最长延迟 30 秒生效
export const MODEL_ADDRESS_CACHE_TTL_MS = 30_000;

// info 模型地址缓存命名空间
const MODEL_ADDRESS_CACHE_NAMESPACE = 'gateway-model-address';

// info 模型地址缓存实例
const modelAddressCache: SharedCache<ResolvedGatewayModelAddress> =
  getOrCreateCache<ResolvedGatewayModelAddress>(
    MODEL_ADDRESS_CACHE_NAMESPACE,
    'resolve',
  );

// info 解析模型地址（优先命中缓存）
export async function resolveGatewayModelAddressCached(
  modelAddress: string,
): Promise<ResolvedGatewayModelAddress> {
  const cached = modelAddressCache.get(modelAddress);
  if (cached) {
    return cached;
  }

  const resolved = await resolveGatewayModelAddress(modelAddress);
  modelAddressCache.set(modelAddress, resolved, true, MODEL_ADDRESS_CACHE_TTL_MS);
  return resolved;
}

// info 清空模型地址缓存（provider 配置变更后调用）
export function clearGatewayModelAddressCache(): void {
  modelAddressCache.clear();
}
