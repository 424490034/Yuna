/**
 * chatLatencyCacheStatsWiring — 把四类既有缓存计数接入轮次耗时采集器
 *
 * 只在进程内注册一次；读取为纯内存，零额外 IO。
 */
import {
  registerChatLatencyCacheStatsReader,
  type ChatCacheDelta,
  type ChatTurnCacheDelta,
} from './chatLatencyTraceCore';
import { readEstimateCacheStats } from './tokenizer/tokenizerEstimateCache';
import { readMessageEstimateCacheStats } from './tokenizer/messageEstimateCache';
import { readStablePrefixStats } from './contextEntries/stablePrefixStats';
import { readIdeReadFileCacheStats } from './ideReadFileCache';

/** 是否已注册（幂等） */
let installed = false;

/** 统一裁剪为五字段增量（忽略各模块附加字段） */
function toDelta(input: {
  hit: number;
  miss: number;
  evict: number;
  invalidate: number;
  skip: number;
}): ChatCacheDelta {
  return {
    hit: input.hit,
    miss: input.miss,
    evict: input.evict,
    invalidate: input.invalidate,
    skip: input.skip,
  };
}

/** 读取四类缓存快照 */
function readAllCacheStats(): ChatTurnCacheDelta {
  return {
    tokenizer: toDelta(readEstimateCacheStats()),
    message: toDelta(readMessageEstimateCacheStats()),
    stablePrefix: toDelta(readStablePrefixStats()),
    readFile: toDelta(readIdeReadFileCacheStats()),
  };
}

/** 注册读取器（重复调用无副作用） */
export function installChatLatencyCacheStatsWiring(): void {
  if (installed) {
    return;
  }
  installed = true;
  registerChatLatencyCacheStatsReader(readAllCacheStats);
}
