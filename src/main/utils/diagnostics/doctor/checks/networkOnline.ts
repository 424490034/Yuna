// info 检查：网络连通（解析公共域名判定离线态；并发探测任一成功即视为在线）

import { promises as dns } from 'node:dns';

import type { DoctorContext, DoctorProbeOutcome } from '../types';

type NetworkOutcome = DoctorProbeOutcome<'network-online'>;

// info 探测目标（任一解析成功即在线）与超时
const PROBE_HOSTS = ['www.baidu.com', 'dns.alidns.com'];
const PROBE_TIMEOUT_MS = 3000;

// info 带超时的域名解析
async function resolveHost(host: string): Promise<boolean> {
  const deadline = new Promise<never>((_resolve, reject) => {
    setTimeout(() => reject(new Error('timeout')), PROBE_TIMEOUT_MS);
  });
  try {
    await Promise.race([dns.resolve(host), deadline]);
    return true;
  } catch {
    return false;
  }
}

async function run(_ctx: DoctorContext): Promise<NetworkOutcome> {
  // info 并发探测：任一成功即在线（避免单一域名故障误报）
  const results = await Promise.all(PROBE_HOSTS.map(resolveHost));
  const resolvedCount = results.filter(Boolean).length;
  if (resolvedCount > 0) {
    return {
      status: 'pass',
      devMessage: `网络连通（${resolvedCount}/${PROBE_HOSTS.length} 域名解析成功）`,
      evidence: [{ key: 'resolvedCount', value: resolvedCount, dataClass: 'public' }],
    };
  }
  return {
    status: 'warn',
    attribution: 'transient',
    detail: { variant: 'offline' },
    actions: [],
    devMessage: '全部探测域名解析失败，疑似离线',
    evidence: [{ key: 'resolvedCount', value: 0, dataClass: 'public' }],
  };
}

export const networkOnlineCheck = {
  id: 'network-online' as const,
  run,
  fixes: {},
};
