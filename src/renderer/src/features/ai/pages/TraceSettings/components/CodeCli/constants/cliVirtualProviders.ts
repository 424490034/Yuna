// info 编码 CLI 虚拟供应商条目常量（own-login / 本地 API 网关）
// info 虚拟条目只参与前端展示与排序，不写入 openclaw provider store，后端按专属 id 特殊处理
import {
  CLI_API_GATEWAY_PROVIDER_ID,
  CLI_OWN_LOGIN_PROVIDER_ID,
} from '../../../../../../../../../shared/types/codeCli';
import type { ProviderAccount } from '../../../../../../../features/openclaw/lib/providers';

// info 空时间戳（虚拟条目不落库，仅满足 ProviderAccount 必填字段）
const EMPTY_TIMESTAMP = '';

// info own-login 虚拟条目（「使用 CLI 自身登录」）
// info 无模型选择，启用时后端仅写入工具参数并剥离受管凭证/模型键
export const OWN_LOGIN_PROVIDER: ProviderAccount = {
  id: CLI_OWN_LOGIN_PROVIDER_ID,
  vendorId: 'custom',
  label: '使用 CLI 自身登录',
  authMode: 'local',
  enabled: true,
  isDefault: false,
  createdAt: EMPTY_TIMESTAMP,
  updatedAt: EMPTY_TIMESTAMP,
};

// info 本地 API 网关虚拟条目（「本地 API 网关」）
// info 需选择底层供应商 + 模型，启用时后端将 baseUrl/apiKey 指向本地网关，真实 key 不落盘
export function buildGatewayProviderAccount(): ProviderAccount {
  return {
    id: CLI_API_GATEWAY_PROVIDER_ID,
    vendorId: 'custom',
    label: '本地 API 网关',
    authMode: 'local',
    enabled: true,
    isDefault: false,
    createdAt: EMPTY_TIMESTAMP,
    updatedAt: EMPTY_TIMESTAMP,
  };
}
