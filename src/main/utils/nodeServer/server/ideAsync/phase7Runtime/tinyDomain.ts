/**
 * 小模型域 — 只读扫描本地缓存目录，默认不触发网络下载。
 */

import {
  resolveTinyModelCacheRoot,
} from '../../../../aiRuntime/ide/tiny/tinyModelCachePathCore';
import {
  listTinyModelVersions,
} from '../../../../aiRuntime/ide/tiny/tinyModelManagerCore';
import type {
  Phase7DomainAction,
  Phase7DomainContext,
  Phase7DomainDefinition,
} from './types';
import { readOptionalString } from './support';

/** 列出本地小模型版本 */
function readTinyList(context: Phase7DomainContext): Record<string, unknown> {
  /** 解析后的缓存根目录 */
  const cacheRoot = resolveTinyModelCacheRoot({
    cacheRoot: readOptionalString(context.payload, 'cacheRoot'),
  });
  /** 版本列表结果 */
  const result = listTinyModelVersions({ cacheRoot });
  return { domain: 'tiny', ...result };
}

/** 小模型域动作表（status/health/list 共用只读扫描） */
const tinyActions: Record<string, Phase7DomainAction> = {
  status: readTinyList,
  health: readTinyList,
  list: readTinyList,
};

/** 小模型域定义 */
export const tinyDomain: Phase7DomainDefinition = { actions: tinyActions };
