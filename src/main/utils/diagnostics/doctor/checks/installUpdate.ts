// info 检查：应用更新可用性（读取更新器缓存状态，不发网络请求；未打包环境跳过判定）

import { getAppUpdater } from '../../../openclaw/updater';
import type { DoctorContext, DoctorProbeOutcome } from '../types';

type UpdateOutcome = DoctorProbeOutcome<'install-update-available'>;

// info 更新器缓存状态形状（宽松读取）
type UpdaterStatus = {
  status?: string;
  info?: { version?: string };
};

async function run(_ctx: DoctorContext): Promise<UpdateOutcome> {
  // info 未打包（开发环境）无更新器：不构成问题
  const updater = getAppUpdater();
  if (!updater) {
    return { status: 'pass', devMessage: '当前环境无自动更新器' };
  }
  const status = (updater.getStatus?.() ?? {}) as UpdaterStatus;
  if (status.status === 'available' || status.status === 'downloaded') {
    return {
      status: 'warn',
      attribution: 'transient',
      detail: { variant: 'available', params: { version: String(status.info?.version ?? '') } },
      actions: [],
      devMessage: `发现新版本 ${status.info?.version ?? ''}`,
      evidence: [{ key: 'version', value: String(status.info?.version ?? ''), dataClass: 'public' }],
    };
  }
  return { status: 'pass', devMessage: '当前已是最新版本' };
}

export const installUpdateCheck = {
  id: 'install-update-available' as const,
  run,
  fixes: {},
};
