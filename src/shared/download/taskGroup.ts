// info 下载中心批次元数据
import type { DownloadTaskSourceId } from './taskSource'

/** 批次类型 */
export type DownloadTaskGroupKind =
  | 'filee.cli'
  | 'filee.engine'
  | 'gptsovits.engine'
  | 'local-model'
  | 'pet-pack'
  | 'app-update'

/** 下载批次元数据 */
export interface DownloadTaskGroupMeta {
  /** 批次唯一标识 */
  id: string
  /** 批次类型 */
  kind: DownloadTaskGroupKind
  /** 主来源 */
  source: DownloadTaskSourceId
  /** 动态标题 */
  title?: string
  /** 创建时间 */
  createdAt: number
}

/** 批次 id 合法格式 */
const GROUP_ID_PATTERN = /^[A-Za-z0-9:_-]{1,128}$/

/**
 * 判断值是否为合法批次元数据
 * @param value 待校验值
 * @returns 是否合法
 */
export function isDownloadTaskGroupMeta(
  value: unknown,
): value is DownloadTaskGroupMeta {
  if (!value || typeof value !== 'object') return false
  const record = value as Record<string, unknown>
  return (
    typeof record.id === 'string' &&
    GROUP_ID_PATTERN.test(record.id) &&
    typeof record.kind === 'string' &&
    typeof record.source === 'string' &&
    (record.title === undefined || typeof record.title === 'string') &&
    typeof record.createdAt === 'number'
  )
}
