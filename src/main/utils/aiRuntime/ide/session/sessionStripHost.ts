/**
 * 会话回放数据剥离宿主（文件规划 + 原子替换）
 *
 * 口径：
 * - 规划阶段只读取文件并产出计划，不写盘；
 * - 落盘阶段先写同目录临时文件，校验原文件大小/修改时间/inode 未变后原子改名；
 * - 保留原文件修改时间；未命中剥离的行按原始字节写回，畸形行字节不变；
 * - 符号链接与多硬链接文件跳过，避免破坏链接语义。
 */

import type { BigIntStats } from 'node:fs';
import * as fs from 'node:fs/promises';

import { StoreStorageKey } from '../../../../consts';
import { getIdeYunaSettingsStore } from '../chat/ideYunaSettingsStore';
import { buildBranch } from './sessionEntriesCore';
import { parseHeaderLine } from './sessionJsonlCore';
import { loadValidatedSessionEntries } from './sessionMigrationCore';
import {
  isSessionStripIdle,
  planSessionStrip,
  resolveSessionStripConfig,
  stripRecordReplayData,
  type SessionStripConfig,
  type SessionStripLine,
  type SessionStripPlan,
} from './sessionStripCore';

/** 规划时文件快照（原子替换前置校验） */
export interface SessionStripFileSnapshot {
  /** 文件体积 */
  size: bigint;
  /** 修改时间（纳秒） */
  mtimeNs: bigint;
  /** 访问时间（纳秒） */
  atimeNs: bigint;
  /** inode（0 表示文件系统不提供） */
  ino: bigint;
}

/** 单个文件的剥离计划 */
export interface SessionStripFilePlan {
  /** 会话文件路径 */
  file: string;
  /** 规划时的文件快照 */
  snapshot: SessionStripFileSnapshot;
  /** 剥离计划 */
  plan: SessionStripPlan;
  /** 规划时行数（替换前一致性校验） */
  lineCount: number;
}

/** 剥离目标（来自维护扫描结果） */
export interface SessionStripTarget {
  /** 会话文件路径 */
  file: string;
  /** 是否活跃（有在途写入） */
  active: boolean;
}

/** 调用方覆盖设置域的运行选项 */
export interface SessionStripRunOptions {
  /** 是否启用（缺省读设置域） */
  enabled?: boolean;
  /** 空闲天数阈值（缺省读设置域） */
  idleDays?: number;
  /** 是否落盘（缺省 false 表示干跑） */
  apply?: boolean;
}

/** 剥离结论 */
export interface SessionStripPassResult {
  /** 扫描文件数 */
  scanned: number;
  /** 可剥离文件数 */
  wouldStrip: number;
  /** 实际改写文件数 */
  stripped: number;
  /** 剥离记录数 */
  records: number;
  /** 预计/实际减少字节数 */
  bytes: number;
  /** 跳过的活跃文件数 */
  skippedActive: number;
  /** 是否干跑 */
  dryRun: boolean;
  /** 逐条错误 */
  errors: string[];
}

/** 临时文件序号（同进程内防碰撞） */
let stripTempSeq = 0;

/** 读取 IDE 设置快照（缺失或异常返回空对象） */
function readIdeSettingsRoot(): Record<string, unknown> {
  try {
    const stored = getIdeYunaSettingsStore().get(StoreStorageKey.IdeYunaSettingsStore) as
      | Record<string, unknown>
      | undefined;
    if (!stored || typeof stored !== 'object' || Array.isArray(stored)) {
      return {};
    }
    return stored;
  } catch {
    return {};
  }
}

/** 从进程内设置存储解析剥离配置（缺省关闭且干跑） */
export function resolveSessionStripConfigFromSettings(): SessionStripConfig {
  return resolveSessionStripConfig(readIdeSettingsRoot());
}

/** 拆分会话文件行（去掉末尾换行产生的空串） */
function splitSessionLines(text: string): string[] {
  const lines = text.split('\n');
  while (lines.length > 0 && lines[lines.length - 1] === '') {
    lines.pop();
  }
  return lines;
}

/** 解析单行 JSON（失败返回 undefined，调用方保留原始字节） */
function parseLineRecord(line: string): unknown {
  try {
    return JSON.parse(line) as unknown;
  } catch {
    return undefined;
  }
}

/** 读取并解析会话文件行（保留行号与原始字节长度） */
async function readSessionStripLines(
  file: string,
): Promise<{ headerVersion: number; lines: SessionStripLine[] }> {
  const text = await fs.readFile(file, 'utf-8');
  const texts = splitSessionLines(text);
  const lines: SessionStripLine[] = texts.map((line, index) => ({
    index,
    record: parseLineRecord(line),
    byteLength: Buffer.byteLength(line, 'utf-8'),
  }));
  let headerVersion = 0;
  try {
    headerVersion = parseHeaderLine(texts[0] ?? '').version;
  } catch {
    headerVersion = 0;
  }
  return { headerVersion, lines };
}

/** 提取文件快照 */
function snapshotOf(stat: BigIntStats): SessionStripFileSnapshot {
  return { size: stat.size, mtimeNs: stat.mtimeNs, atimeNs: stat.atimeNs, ino: stat.ino };
}

/**
 * 规划单个会话文件的剥离
 *
 * @param input 文件路径、当前时间与空闲天数
 * @returns 剥离计划；非普通文件、多链接、未超空闲阈值或无候选时返回 undefined
 */
export async function planSessionStripFile(input: {
  /** 会话文件路径 */
  file: string;
  /** 当前时间（毫秒） */
  now: number;
  /** 空闲天数阈值 */
  idleDays: number;
}): Promise<SessionStripFilePlan | undefined> {
  let stat: BigIntStats;
  try {
    stat = await fs.lstat(input.file, { bigint: true });
  } catch {
    return undefined;
  }
  // 符号链接与多硬链接不重写：改名会替换链接本身或拆分链接
  if (!stat.isFile() || stat.nlink !== 1n) {
    return undefined;
  }
  if (!isSessionStripIdle({ mtimeMs: Number(stat.mtimeMs), now: input.now, idleDays: input.idleDays })) {
    return undefined;
  }
  const { headerVersion, lines } = await readSessionStripLines(input.file);
  if (lines.length <= 1) {
    return undefined;
  }
  const { entries } = loadValidatedSessionEntries({
    headerVersion,
    rawEntries: lines.slice(1).map((line) => line.record),
  });
  const branchIds = buildBranch(entries).map((entry) => entry.id);
  const plan = planSessionStrip({ lines, branchIds });
  if (plan.records === 0) {
    return undefined;
  }
  return { file: input.file, snapshot: snapshotOf(stat), plan, lineCount: lines.length };
}

/** 判定文件仍为规划时的那份（大小/修改时间/inode 一致） */
async function isTargetUnchanged(
  file: string,
  snapshot: SessionStripFileSnapshot,
): Promise<boolean> {
  try {
    const current = await fs.lstat(file, { bigint: true });
    if (current.size !== snapshot.size || current.mtimeNs !== snapshot.mtimeNs) {
      return false;
    }
    // inode 为 0 表示文件系统不提供稳定编号，跳过该项
    if (snapshot.ino !== 0n && current.ino !== snapshot.ino) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

/** 纳秒时间戳转 utimes 秒（微秒精度） */
function utimeSeconds(ns: bigint): number {
  return Number(ns / 1000n) / 1e6;
}

/**
 * 按计划原子替换会话文件
 *
 * @param filePlan 规划产物
 * @returns 是否替换成功；原文件在规划后发生变化或写入失败时返回 false 且不改动原文件
 */
export async function applySessionStrip(filePlan: SessionStripFilePlan): Promise<boolean> {
  const { file, snapshot, plan } = filePlan;
  let text: string;
  try {
    text = await fs.readFile(file, 'utf-8');
  } catch {
    return false;
  }
  const endsWithNewline = text.endsWith('\n');
  const texts = splitSessionLines(text);
  if (texts.length !== filePlan.lineCount) {
    return false;
  }
  const next = texts.map((line, index) => {
    if (!plan.stripLines.has(index)) {
      return line;
    }
    const record = parseLineRecord(line);
    const result = stripRecordReplayData(record);
    return result.changed ? JSON.stringify(record) : line;
  });
  const content = endsWithNewline ? `${next.join('\n')}\n` : next.join('\n');
  stripTempSeq += 1;
  const temp = `${file}.strip-tmp-${process.pid}-${stripTempSeq}`;
  try {
    await fs.writeFile(temp, content, 'utf-8');
    // 保持原文件时间戳，避免剥离被误判为最近活动
    await fs.utimes(temp, utimeSeconds(snapshot.atimeNs), utimeSeconds(snapshot.mtimeNs));
    if (!(await isTargetUnchanged(file, snapshot))) {
      return false;
    }
    await fs.rename(temp, file);
    return true;
  } catch {
    return false;
  } finally {
    await fs.rm(temp, { force: true }).catch(() => undefined);
  }
}

/** 取错误描述 */
function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * 对扫描结果执行回放数据剥离（干跑只统计）
 *
 * @param input 目标列表、当前时间与配置
 * @returns 剥离结论
 */
export async function runSessionStripPass(input: {
  /** 剥离目标 */
  items: readonly SessionStripTarget[];
  /** 当前时间（毫秒） */
  now: number;
  /** 剥离配置 */
  config: SessionStripConfig;
}): Promise<SessionStripPassResult> {
  const result: SessionStripPassResult = {
    scanned: input.items.length,
    wouldStrip: 0,
    stripped: 0,
    records: 0,
    bytes: 0,
    skippedActive: 0,
    dryRun: input.config.apply !== true,
    errors: [],
  };
  for (const item of input.items) {
    if (item.active) {
      result.skippedActive += 1;
      continue;
    }
    let filePlan: SessionStripFilePlan | undefined;
    try {
      filePlan = await planSessionStripFile({
        file: item.file,
        now: input.now,
        idleDays: input.config.idleDays,
      });
    } catch (error) {
      result.errors.push(`${item.file}: ${errorMessage(error)}`);
      continue;
    }
    if (!filePlan) {
      continue;
    }
    result.wouldStrip += 1;
    result.records += filePlan.plan.records;
    result.bytes += filePlan.plan.strippedBytes;
    if (result.dryRun) {
      continue;
    }
    try {
      if (await applySessionStrip(filePlan)) {
        result.stripped += 1;
      } else {
        result.errors.push(`${item.file}: 规划后文件已变化，跳过改写`);
      }
    } catch (error) {
      result.errors.push(`${item.file}: ${errorMessage(error)}`);
    }
  }
  return result;
}
