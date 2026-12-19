/**
 * OVNFS 域 — 默认 worktree，仅显式启用且可用时切换 OVNFS；提供受控读写与生命周期动作。
 */

import { ovnfsWriteActions, readOvnfsStatus } from './ovnfsRuntime';
import type { Phase7DomainAction, Phase7DomainDefinition } from './types';

/** OVNFS 域动作表（status 与 health 同口径） */
const ovnfsActions: Record<string, Phase7DomainAction> = {
  status: readOvnfsStatus,
  health: readOvnfsStatus,
  ...ovnfsWriteActions,
};

/** OVNFS 域定义 */
export const ovnfsDomain: Phase7DomainDefinition = { actions: ovnfsActions };
