/**
 * 租用实例探测：一段 bash 脚本收集 GPU / 磁盘 / 系统与 llama.cpp 目录，及解析。
 */
import type { RemoteGpu, RemoteProbe } from '../../../shared/localLlm/remote';

// 探测脚本
export const PROBE_SCRIPT = [
  'echo "GPUS_BEGIN"',
  'nvidia-smi --query-gpu=index,name,memory.total,memory.used,utilization.gpu --format=csv,noheader,nounits 2>/dev/null',
  'echo "DISK_BEGIN"',
  'df -k ~ | tail -1',
  'echo "OS_BEGIN"',
  'uname -s -r -m',
  'echo "LLAMA_BEGIN"',
  'test -d /llama.cpp && echo yes || echo no',
].join('\n');

// 解析探测输出；GPU 段缺失时 gpus 为空
export function parseProbe(stdout: string): RemoteProbe {
  const gpus: RemoteGpu[] = [];
  let diskFreeGb = 0;
  let os = '';
  let hasLlama = false;
  let section = '';
  for (const rawLine of stdout.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) continue;
    if (line === 'GPUS_BEGIN') {
      section = 'gpus';
      continue;
    }
    if (line === 'DISK_BEGIN') {
      section = 'disk';
      continue;
    }
    if (line === 'OS_BEGIN') {
      section = 'os';
      continue;
    }
    if (line === 'LLAMA_BEGIN') {
      section = 'llama';
      continue;
    }
    if (section === 'gpus') {
      const parts = line.split(',').map((part) => part.trim());
      const index = Number(parts[0]);
      const total = Number(parts[2]);
      const used = Number(parts[3]);
      const util = Number(parts[4]);
      if (Number.isFinite(index) && parts[1] && Number.isFinite(total)) {
        gpus.push({
          index,
          name: parts[1],
          totalMiB: Math.round(total),
          usedMiB: Number.isFinite(used) ? Math.round(used) : 0,
          utilization: Number.isFinite(util) ? Math.round(util) : 0,
        });
      }
    } else if (section === 'disk') {
      const parts = line.split(/\s+/);
      const freeKb = Number(parts[3]);
      if (Number.isFinite(freeKb)) diskFreeGb = Math.round((freeKb / 1024 / 1024) * 10) / 10;
    } else if (section === 'os') {
      os = line;
    } else if (section === 'llama') {
      hasLlama = line === 'yes';
    }
  }
  return { gpus, diskFreeGb, os, hasLlama };
}
