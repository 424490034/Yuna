/**
 * perfCalibrationIndexProbe — 会话索引与检索链路采样。
 *
 * 口径：
 * - 索引探针每次都从空库全量同步真实会话文件，样本覆盖解析、写库与提交；
 * - 检索探针在已建好的库里复用真实查询函数，覆盖会话命中与消息命中；
 * - 每轮同步后立即关闭连接并清理临时库，磁盘占用按迭代数有界；
 * - 维度键由真实文件数分桶生成，small/medium/large 口径与线上一致。
 */

import * as fs from 'node:fs';
import * as path from 'node:path';

import { closeTranscriptIndex } from '../../ide/session/sessionTranscriptIndexDb';
import { wordQuery } from '../../ide/session/sessionSearchQueryCore';
import {
  queryTranscriptMessages,
  queryTranscriptSessionIds,
  syncTranscriptIndex,
} from '../../ide/session/sessionTranscriptIndexCore';
import { measurePerfAsync, measurePerfSync } from '../perfBudgetCore';
import { buildIndexPerfDimensions, formatDimensionKey } from '../perfDimensions';
import type { SessionFixture } from './perfCalibrationFixture';
import type { CalibrationProbeResult } from './perfCalibrationTypes';

/** 检索预热次数 */
const SEARCH_WARMUP = 5;

/** 每次消息查询的条数 */
const SEARCH_MESSAGES_PER_SESSION = 5;

/** 索引探针参数 */
export interface IndexProbeOptions {
  /** 会话夹具 */
  fixture: SessionFixture;
  /** 临时工作目录 */
  workDir: string;
  /** 全量同步采样次数 */
  syncIterations: number;
  /** 检索采样次数 */
  searchIterations: number;
}

/** 构造索引维度信息 */
function resolveIndexDimension(fixture: SessionFixture): {
  labels: ReturnType<typeof buildIndexPerfDimensions>;
  dimensionKey: string;
} {
  const labels = buildIndexPerfDimensions(fixture.fileCount);
  const dimensionKey = formatDimensionKey('index', labels);
  if (!dimensionKey) {
    throw new Error('[perf-calibration] 索引维度键缺失');
  }
  return { labels, dimensionKey };
}

/** 执行全量同步采样 */
async function sampleFullSync(options: IndexProbeOptions): Promise<number[]> {
  const { fixture, workDir } = options;
  const iterations = Math.max(1, Math.floor(options.syncIterations));
  const samples: number[] = [];
  for (let index = 0; index < iterations; index += 1) {
    const dbDir = path.join(workDir, `sync-${index}`);
    const dbPath = path.join(dbDir, 'transcripts.db');
    const measured = await measurePerfAsync(() =>
      syncTranscriptIndex({ sessionsRoot: fixture.root, dbPath }),
    );
    if (
      measured.result.outcome !== 'synced' ||
      measured.result.files !== fixture.fileCount ||
      measured.result.messages !== fixture.messageCount
    ) {
      throw new Error(
        `[perf-calibration] 索引同步结果异常：${measured.result.outcome}/${measured.result.files}/${measured.result.messages}`,
      );
    }
    closeTranscriptIndex(dbPath);
    fs.rmSync(dbDir, { recursive: true, force: true });
    samples.push(measured.durationMs);
  }
  return samples;
}

/** 执行检索采样 */
function sampleSearch(options: IndexProbeOptions, dbPath: string): number[] {
  const query = wordQuery('commonsmoke');
  if (!query) {
    throw new Error('[perf-calibration] 检索词解析失败');
  }
  const iterations = Math.max(1, Math.floor(options.searchIterations));
  const warmupTask = (): number => {
    const ids = queryTranscriptSessionIds(query.match, dbPath);
    const first = ids[0] ?? 't-0';
    const hits = queryTranscriptMessages({
      match: query.match,
      sessionIds: [first],
      perSession: SEARCH_MESSAGES_PER_SESSION,
      dbPath,
    });
    return ids.length + hits.length;
  };
  const initial = warmupTask();
  if (initial <= 0) {
    throw new Error('[perf-calibration] 检索预热无命中');
  }
  for (let index = 0; index < SEARCH_WARMUP; index += 1) {
    warmupTask();
  }
  const samples: number[] = [];
  for (let index = 0; index < iterations; index += 1) {
    const measured = measurePerfSync(warmupTask);
    samples.push(measured.durationMs);
  }
  return samples;
}

/**
 * 执行索引与检索探针。
 * @param options 探针参数
 * @returns 索引同步与检索两组探针结果
 */
export async function runIndexProbes(
  options: IndexProbeOptions,
): Promise<CalibrationProbeResult[]> {
  const { labels, dimensionKey } = resolveIndexDimension(options.fixture);
  const syncSamples = await sampleFullSync(options);

  const searchDir = path.join(options.workDir, 'search');
  const searchDbPath = path.join(searchDir, 'transcripts.db');
  const syncForSearch = await measurePerfAsync(() =>
    syncTranscriptIndex({ sessionsRoot: options.fixture.root, dbPath: searchDbPath }),
  );
  if (syncForSearch.result.files !== options.fixture.fileCount) {
    throw new Error('[perf-calibration] 检索库准备失败');
  }
  let searchSamples: number[] = [];
  try {
    searchSamples = sampleSearch(options, searchDbPath);
  } finally {
    closeTranscriptIndex(searchDbPath);
  }

  return [
    {
      probe: `index.sync.${labels.rootScale ?? 'empty'}`,
      metric: 'index',
      labels,
      dimensionKey,
      samples: syncSamples,
    },
    {
      probe: `index.search.${labels.rootScale ?? 'empty'}`,
      metric: 'index',
      labels,
      dimensionKey,
      samples: searchSamples,
      note: '检索探针耗时远低于全量同步，仅用于观察检索长尾',
    },
  ];
}
