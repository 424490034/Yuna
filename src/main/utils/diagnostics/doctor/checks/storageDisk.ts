// info 检查：磁盘剩余空间（userData 所在盘；不足时按阈值分级告警）

import { promises as fs } from 'node:fs';

import { app } from 'electron';

import type { DoctorContext, DoctorProbeOutcome } from '../types';

type StorageOutcome = DoctorProbeOutcome<'storage-disk-space'>;

// info 空间阈值（GB）：低于 critical 判 fail，低于 low 判 warn
const CRITICAL_FREE_GB = 5;
const LOW_FREE_GB = 20;
const GB = 1024 ** 3;

async function run(_ctx: DoctorContext): Promise<StorageOutcome> {
  const userDataPath = app.getPath('userData');
  const stats = await fs.statfs(userDataPath);
  const freeGb = Math.round((stats.bavail * stats.bsize) / GB);
  const evidence = [{ key: 'freeGb', value: freeGb, dataClass: 'public' as const }];
  if (freeGb < CRITICAL_FREE_GB) {
    return {
      status: 'fail',
      attribution: 'user-fixable',
      detail: { variant: 'critical', params: { freeGb } },
      actions: [],
      devMessage: `磁盘剩余空间仅 ${freeGb}GB`,
      evidence,
    };
  }
  if (freeGb < LOW_FREE_GB) {
    return {
      status: 'warn',
      attribution: 'user-fixable',
      detail: { variant: 'low', params: { freeGb } },
      actions: [],
      devMessage: `磁盘剩余空间 ${freeGb}GB`,
      evidence,
    };
  }
  return { status: 'pass', devMessage: `磁盘剩余空间 ${freeGb}GB`, evidence };
}

export const storageDiskCheck = {
  id: 'storage-disk-space' as const,
  run,
  fixes: {},
};
