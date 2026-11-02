// info 检查：近期日志错误扫描（近 7 天 run_error 日志的 ERROR 行计数与样本）
// info 样本可能携带路径等本机信息，dataClass 标记 local_only（复制/导出视图按分级过滤）

import { promises as fs } from 'node:fs';
import { join } from 'node:path';

import { LOG_PATH } from '../../../../config/folderAssets';
import type { DoctorContext, DoctorProbeOutcome } from '../types';

type LogsOutcome = DoctorProbeOutcome<'logs-recent-findings'>;

// info 扫描回看天数
const SCAN_DAYS = 7;
// info 样本条数上限与单条截断长度
const SAMPLE_LIMIT = 3;
const SAMPLE_MAX_CHARS = 160;

// info 近 7 天的日志目录与文件名（yyyy-M-d 形态，与日志器命名规则一致）
function recentLogFiles(now = new Date()): { dir: string; file: string }[] {
  const days: { dir: string; file: string }[] = [];
  for (let offset = 0; offset < SCAN_DAYS; offset += 1) {
    const day = new Date(now.getFullYear(), now.getMonth(), now.getDate() - offset);
    const dateStr = `${day.getFullYear()}-${day.getMonth() + 1}-${day.getDate()}`;
    days.push({ dir: join(LOG_PATH, dateStr), file: `run_error_${dateStr}.log` });
  }
  return days;
}

// info 单文件 ERROR 行计数（读不到按 0 计）
async function countFileErrors(filePath: string): Promise<number> {
  const raw = await fs.readFile(filePath, 'utf-8').catch(() => '');
  return raw.split('\n').filter((line) => line.startsWith('[ERROR') || line.includes('[ERROR]')).length;
}

// info 单文件末段 ERROR 样本（截断防超长）
async function sampleFileErrors(filePath: string): Promise<string[]> {
  const raw = await fs.readFile(filePath, 'utf-8').catch(() => '');
  return raw
    .split('\n')
    .filter((line) => line.includes('[ERROR]'))
    .slice(-SAMPLE_LIMIT)
    .map((line) => (line.length > SAMPLE_MAX_CHARS ? `${line.slice(0, SAMPLE_MAX_CHARS)}…` : line));
}

async function run(_ctx: DoctorContext): Promise<LogsOutcome> {
  const files = recentLogFiles();
  const counts = await Promise.all(files.map(({ dir, file }) => countFileErrors(join(dir, file))));
  const errorCount = counts.reduce((sum, count) => sum + count, 0);
  if (errorCount === 0) {
    return { status: 'pass', devMessage: '近 7 天日志无错误记录' };
  }
  // info 样本取最近一天日志的末段 ERROR 行
  const latest = files[0];
  const samples = await sampleFileErrors(join(latest.dir, latest.file));
  return {
    status: 'warn',
    attribution: 'transient',
    detail: { variant: 'recent_errors', params: { errorCount } },
    actions: [],
    devMessage: `近 7 天日志出现 ${errorCount} 条错误`,
    evidence: [
      { key: 'errorCount', value: errorCount, dataClass: 'public' },
      ...samples.map((sample, index) => ({
        key: `sample_${index}`,
        value: sample,
        dataClass: 'local_only' as const,
      })),
    ],
  };
}

export const logsFindingsCheck = {
  id: 'logs-recent-findings' as const,
  run,
  fixes: {},
};
