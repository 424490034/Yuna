// info Filee 转换任务通知器
// info 任务状态变化时推送壁纸窗口进度，并在终态弹出系统通知、支持点击定位产物

import fs from 'node:fs'
import path from 'node:path'
import { shell } from 'electron'

import { tryWinNotification } from '../ElectronNotification'
import { WallpaperWindows } from '../desktopWindow'
import { aiLogger } from '../logger'
import { FILEE_TASK_EVENT_CHANNEL, type FileeTaskSnapshot } from '../../../shared/types/fileeTask'
import { buildFileeTaskNotification } from './fileeTaskNotifierCore'
import { onFileeTaskChange } from './taskEvents'

// info 是否已注册（防重复注册导致通知翻倍）
let registered = false

// info 推送任务快照到壁纸窗口进度层
function pushToWallpaperWindows(task: FileeTaskSnapshot): void {
  for (const win of WallpaperWindows) {
    if (!win || win.isDestroyed()) continue
    try {
      win.webContents.send(FILEE_TASK_EVENT_CHANNEL, task)
    } catch {
      // info 窗口销毁竞态忽略，不影响任务与其它窗口
    }
  }
}

// info 打开文件所在目录（文件存在则定位高亮，否则打开父目录）
function revealInFolder(filePath: string | undefined): void {
  if (!filePath) return
  try {
    if (fs.existsSync(filePath)) {
      shell.showItemInFolder(filePath)
      return
    }
    const dir = path.dirname(filePath)
    if (fs.existsSync(dir)) {
      void shell.openPath(dir)
    }
  } catch {
    // info 定位失败不影响通知回收
  }
}

/**
 * 注册 Filee 任务通知器
 * 应在应用就绪后调用，确保系统通知窗可创建
 */
export function registerFileeTaskNotifier(): void {
  if (registered) return
  registered = true
  onFileeTaskChange((task) => {
    if (task.kind !== 'convert') return
    const snapshot: FileeTaskSnapshot = task
    pushToWallpaperWindows(snapshot)
    const notification = buildFileeTaskNotification(snapshot)
    if (!notification) return
    const shown = tryWinNotification({
      title: notification.title,
      body: notification.body,
      ...(notification.revealPath
        ? { onClick: () => revealInFolder(notification.revealPath) }
        : {}),
    })
    if (!shown) {
      aiLogger.warn('[filee] 系统通知展示失败:', snapshot.taskId)
    }
  })
}
