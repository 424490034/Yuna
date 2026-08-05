import { getStatus } from './totpManager';

/** 状态查询响应类型 */
export type TotpStatusResponse = {
  hasActiveBinds: boolean;
  totalBinds: number;
};

/** 查询 TOTP 状态 */
export default async function (): Promise<TotpStatusResponse> {
  return getStatus();
}
