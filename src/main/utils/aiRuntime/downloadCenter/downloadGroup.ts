// info 下载中心批次上下文
import { AsyncLocalStorage } from 'node:async_hooks'
import { randomUUID } from 'node:crypto'

import type { DownloadTaskSourceId } from '../../../../shared/download/taskSource'
import type {
  DownloadTaskGroupKind,
  DownloadTaskGroupMeta,
} from '../../../../shared/download/taskGroup'

/** 当前异步调用链的下载批次 */
const storage = new AsyncLocalStorage<DownloadTaskGroupMeta>()

/**
 * 创建批次元数据
 * @param input 批次类型、来源与可选标题
 * @returns 批次元数据
 */
export function createDownloadGroup(input: {
  /** 批次类型 */
  kind: DownloadTaskGroupKind
  /** 主来源 */
  source: DownloadTaskSourceId
  /** 动态标题 */
  title?: string
}): DownloadTaskGroupMeta {
  return {
    id: `dlg_${randomUUID()}`,
    kind: input.kind,
    source: input.source,
    ...(input.title ? { title: input.title } : {}),
    createdAt: Date.now(),
  }
}

/**
 * 在批次上下文中执行异步逻辑
 * @param group 批次元数据
 * @param run 异步逻辑
 * @returns 异步逻辑结果
 */
export function withDownloadGroup<T>(
  group: DownloadTaskGroupMeta,
  run: () => Promise<T>,
): Promise<T> {
  return storage.run(group, run)
}

/**
 * 读取当前批次
 * @returns 当前批次或 undefined
 */
export function getDownloadGroup(): DownloadTaskGroupMeta | undefined {
  return storage.getStore()
}
