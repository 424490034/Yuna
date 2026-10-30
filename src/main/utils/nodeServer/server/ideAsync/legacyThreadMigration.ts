/**
 * legacyThreadMigration — 启动期把历史会话归集到 yuna-ai/legacy（重依赖包装）
 *
 * 纯逻辑见 legacyThreadMigrationCore；本文件负责 electron 路径、快照读写与真实文件移动。
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { app } from 'electron';
import { ensureYunaAiWorkspaces } from './yunaFeatureWorkspaces';
import { migrateLegacyThreadsCore, type LegacyMigrationResult } from './legacyThreadMigrationCore';
import { readSnapshot, writeSnapshot } from './chatRpc';

/**
 * 启动期执行历史会话归集（幂等；失败只记录不阻断启动）
 * @returns 迁移统计
 */
export function migrateLegacyThreadsOnBoot(): LegacyMigrationResult {
  const { legacy } = ensureYunaAiWorkspaces();
  const sessionRoot = path.join(app.getPath('userData'), 'yuna-sessions');
  const snapshot = readSnapshot();
  const result = migrateLegacyThreadsCore({
    sessionRoot,
    homeRoot: path.resolve(os.homedir()),
    legacyRoot: legacy,
    snapshot: { threads: snapshot.threads },
    moveFile: (from, to) => {
      try {
        if (!fs.existsSync(from)) {
          // info 源文件缺失（仅内存会话）视为已迁移，无需移动
          return false;
        }
        fs.mkdirSync(path.dirname(to), { recursive: true });
        if (fs.existsSync(to)) {
          // info 目标已存在：保留目标，删除重复源文件
          fs.rmSync(from, { force: true });
          return false;
        }
        fs.renameSync(from, to);
        return true;
      } catch {
        return false;
      }
    },
  });
  if (result.updated > 0) {
    writeSnapshot(snapshot);
  }
  return result;
}
