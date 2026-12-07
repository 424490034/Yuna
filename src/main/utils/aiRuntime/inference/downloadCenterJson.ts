// info 元数据下载助手
// info 清单、校验和等小文件也统一经下载中心，失败时不回退直连

import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import type { DownloadTaskSourceId } from '../../../../shared/download/taskSource'
import type { DownloadTaskGroupMeta } from '../../../../shared/download/taskGroup'
import { downloadToFile } from './resilientDownload'

/** 下载文本/JSON 的参数 */
export interface DownloadMetadataOptions {
  /** 候选 URL（按优先级） */
  urls: readonly string[]
  /** 下载来源 */
  source: DownloadTaskSourceId
  /** 下载批次 */
  group?: DownloadTaskGroupMeta
  /** 取消信号 */
  signal?: AbortSignal
  /** 最小字节数 */
  minBytes?: number
}

/**
 * 经下载中心下载文本文件
 * @param options 下载参数
 * @returns 文件文本
 */
export async function downloadTextViaCenter(options: DownloadMetadataOptions): Promise<string> {
  const token = crypto.randomBytes(6).toString('hex')
  const dest = path.join(os.tmpdir(), 'yuna-download-center-meta', `${Date.now()}-${token}.txt`)
  try {
    await downloadToFile({
      urls: options.urls,
      dest,
      requireDownloadCenter: true,
      source: options.source,
      ...(options.group ? { group: options.group } : {}),
      minBytes: options.minBytes ?? 1,
      ...(options.signal ? { signal: options.signal } : {}),
    })
    return await fs.promises.readFile(dest, 'utf8')
  } finally {
    await fs.promises.rm(dest, { force: true }).catch(() => undefined)
    await fs.promises.rm(`${dest}.aria2`, { force: true }).catch(() => undefined)
  }
}

/**
 * 经下载中心下载 JSON
 * @param options 下载参数
 * @returns 解析后的 JSON
 */
export async function downloadJsonViaCenter<T>(options: DownloadMetadataOptions): Promise<T> {
  const text = await downloadTextViaCenter(options)
  return JSON.parse(text) as T
}
