// info 修复白名单：只有登记为安全类型的修复组合才允许执行（新增修复必须显式归类）

import type { DoctorCheckId } from '../../../../shared/types/doctor';

/** 安全修复类型：配置事务写入 / 连接重连 */
export type DoctorFixKind = 'config-write' | 'reconnect';

/** 白名单条目 */
export interface DoctorFixAllowance {
  readonly checkId: DoctorCheckId;
  readonly fixId: string;
  readonly kind: DoctorFixKind;
}

/** 安全修复登记表（未登记的组合一律拒绝执行） */
const ALLOWANCES: readonly DoctorFixAllowance[] = [
  { checkId: 'opencode-boot-health', fixId: 'cleanup-legacy-plugins', kind: 'config-write' },
  { checkId: 'mcp-servers-connected', fixId: 'restart', kind: 'reconnect' },
];

/** 查询修复组合是否已登记（未登记返回 undefined） */
export function findDoctorFixAllowance(
  checkId: DoctorCheckId,
  fixId: string,
): DoctorFixAllowance | undefined {
  return ALLOWANCES.find((item) => item.checkId === checkId && item.fixId === fixId);
}
