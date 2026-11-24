/**
 * perfCalibrationProfiles — 分维压测负载档位配置。
 *
 * 口径：
 * - small 档只跑 small 索引与单根工作区，保证默认命令在数十秒内结束；
 * - full 档额外覆盖 medium/large 索引与双根工作区，用于完整阈值校准；
 * - 所有迭代数与夹具规模均显式有界，避免压测自身成为长任务。
 */

import type { CalibrationProfile } from './perfCalibrationTypes';

/** 索引夹具档位 */
export interface IndexFixtureSpec {
  /** 夹具名 */
  name: string;
  /** 会话文件数 */
  files: number;
  /** 每会话消息数 */
  messages: number;
  /** 全量同步采样次数 */
  syncIterations: number;
}

/** 负载档位配置 */
export interface ProfileSpec {
  /** RPC 采样次数 */
  rpcIterations: number;
  /** 检索采样次数 */
  searchIterations: number;
  /** LSP 采样次数 */
  lspIterations: number;
  /** 索引夹具列表 */
  indexFixtures: IndexFixtureSpec[];
  /** 工作区根数量 */
  workspaceRoots: number;
  /** 每根源码文件数 */
  filesPerRoot: number;
}

/** 档位配置表 */
export const PROFILE_SPECS: Record<CalibrationProfile, ProfileSpec> = {
  small: {
    rpcIterations: 120,
    searchIterations: 200,
    lspIterations: 160,
    indexFixtures: [{ name: 'index-small', files: 100, messages: 8, syncIterations: 20 }],
    workspaceRoots: 1,
    filesPerRoot: 8,
  },
  full: {
    rpcIterations: 400,
    searchIterations: 400,
    lspIterations: 400,
    indexFixtures: [
      { name: 'index-small', files: 100, messages: 8, syncIterations: 20 },
      { name: 'index-medium', files: 600, messages: 6, syncIterations: 15 },
      { name: 'index-large', files: 5_200, messages: 2, syncIterations: 12 },
    ],
    workspaceRoots: 2,
    filesPerRoot: 12,
  },
};
