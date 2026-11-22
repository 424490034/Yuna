// info GPT-SoVITS 服务生命周期动作

import { shell } from 'electron'

import path from 'node:path'

import {
  callGptSovitsServer,
  ensureGptSovitsServer,
  getGptSovitsServiceStatus,
  gptSovitsNotReadyError,
  shutdownGptSovitsServer,
} from '../../../aiRuntime/inference/gptsovits/gptsovitsServer'
import { getGptSovitsSettings, resolveGptSovitsDataDir } from '../../../aiRuntime/inference/gptsovits/gptsovitsSettings'

/**
 * 执行服务动作
 * @param action 动作名
 * @returns 动作结果；非服务动作返回 null
 */
export async function runGptSovitsServiceAction(action: string): Promise<unknown | null> {
  switch (action) {
    case 'service-status':
      return getGptSovitsServiceStatus()
    case 'service-restart':
      if (!(await ensureGptSovitsServer())) throw gptSovitsNotReadyError()
      return callGptSovitsServer('/restart', { timeoutMs: 180_000 })
    case 'service-pause':
      return callGptSovitsServer('/pause', { timeoutMs: 5_000 })
    case 'service-resume':
      return callGptSovitsServer('/resume', { timeoutMs: 5_000 })
    case 'service-warmup':
      if (!(await ensureGptSovitsServer())) throw gptSovitsNotReadyError()
      return callGptSovitsServer('/warmup', { timeoutMs: 180_000 })
    case 'service-last':
      return callGptSovitsServer('/last', { method: 'GET', timeoutMs: 5_000 })
    case 'service-playback-status':
      return callGptSovitsServer('/status', { method: 'GET', timeoutMs: 5_000 })
    case 'service-unload':
      return callGptSovitsServer('/unload', { timeoutMs: 60_000 })
    case 'service-open-log': {
      // info 在资源管理器中定位服务日志文件，崩溃排查入口
      const settings = getGptSovitsSettings()
      const logPath = settings.logPath || path.join(resolveGptSovitsDataDir(), 'server.log')
      shell.showItemInFolder(logPath)
      return { opened: logPath }
    }
    case 'service-stop':
      await shutdownGptSovitsServer()
      return { service: false }
    default:
      return null
  }
}
