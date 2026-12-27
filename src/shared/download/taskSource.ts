// info 下载任务来源标识
// info IDE 内部下载在下载中心列表按来源展示徽标，值由主进程写入、渲染层映射文案

/** 下载任务来源 */
export type DownloadTaskSourceId =
  | 'ide.local-model.embedding'
  | 'ide.local-model.ocr'
  | 'ide.local-model.stt'
  | 'ide.local-model.tts'
  | 'ide.local-model.ffmpeg'
  | 'ide.local-model.runtime'
  | 'ide.local-model.llm'
  | 'ide.gptsovits.engine'
  | 'ide.gptsovits.metadata'
  | 'ide.filee.cli'
  | 'ide.filee.metadata'
  | 'ide.filee.engine'
  | 'ide.pet-pack.market'
  | 'app.update'

/** 全部来源，用于运行时校验 */
export const DOWNLOAD_TASK_SOURCE_IDS: readonly DownloadTaskSourceId[] = [
  'ide.local-model.embedding',
  'ide.local-model.ocr',
  'ide.local-model.stt',
  'ide.local-model.tts',
  'ide.local-model.ffmpeg',
  'ide.local-model.runtime',
  'ide.local-model.llm',
  'ide.gptsovits.engine',
  'ide.gptsovits.metadata',
  'ide.filee.cli',
  'ide.filee.metadata',
  'ide.filee.engine',
  'ide.pet-pack.market',
  'app.update',
]

/**
 * 判断值是否为合法下载来源
 * @param value 待校验值
 * @returns 是否合法
 */
export function isDownloadTaskSourceId(value: unknown): value is DownloadTaskSourceId {
  return typeof value === 'string' && (DOWNLOAD_TASK_SOURCE_IDS as readonly string[]).includes(value)
}

/**
 * 来源所属展示分组
 * @param source 下载来源
 * @returns 分组键，用于渲染层选择徽标文案
 */
export function downloadTaskSourceGroup(
  source: DownloadTaskSourceId,
): 'local-model' | 'gptsovits' | 'filee' | 'pet-pack' | 'app-update' {
  if (source.startsWith('ide.local-model.')) return 'local-model'
  if (source.startsWith('ide.gptsovits.')) return 'gptsovits'
  if (source.startsWith('ide.pet-pack.')) return 'pet-pack'
  if (source === 'app.update') return 'app-update'
  return 'filee'
}
