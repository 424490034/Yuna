import { getBinds } from './totpManager';
import { TotpBind } from './totpManager';

/** 绑定列表响应类型 */
export type ListTotpBindsResponse = {
  binds: TotpBind[];
};

/** 获取所有绑定列表（Secret 脱敏） */
export default async function (): Promise<ListTotpBindsResponse> {
  return { binds: getBinds() };
}
