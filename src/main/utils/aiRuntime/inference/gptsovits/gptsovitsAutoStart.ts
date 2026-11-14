// info GPT-SoVITS 启动后延迟拉起
// info 仅在已安装引擎且任一 TTS 入口（含定制化配置）使用 GPT-SoVITS 时执行，避免无谓占用显存

import { resolveTtsProfileForEntry } from '../../ide/voice/voiceSettingsCore'
import { TTS_ENTRY_IDS } from '../../../../../shared/ide/voiceTtsSettings'
import { getGptSovitsSettings } from './gptsovitsSettings'
import { isGptSovitsEngineReady } from './gptsovitsService'
import { ensureGptSovitsServer } from './gptsovitsServer'

/** 默认延迟（毫秒） */
const DEFAULT_DELAY_MS = 15_000

/** 已安排的定时器 */
let timer: NodeJS.Timeout | null = null

/**
 * 安排延迟拉起
 * @param delayMs 延迟毫秒数
 */
export function scheduleGptSovitsAutoStart(delayMs = DEFAULT_DELAY_MS): void {
  if (timer) return
  timer = setTimeout(() => {
    timer = null
    void (async () => {
      try {
        const settings = getGptSovitsSettings()
        if (!settings.autoStart) return
        // info 任一入口解析后使用 GPT-SoVITS 即视为需要拉起
        const needsGptSovits = TTS_ENTRY_IDS.some((entry) => {
          const profile = resolveTtsProfileForEntry(entry)
          return profile.engine === 'local' && profile.localTtsModel === 'gptsovits'
        })
        if (!needsGptSovits) return
        if (!(await isGptSovitsEngineReady())) return
        await ensureGptSovitsServer()
      } catch {
        // info 自动拉起失败不影响应用启动
      }
    })()
  }, delayMs)
  timer.unref?.()
}

/** 取消已安排的拉起 */
export function cancelGptSovitsAutoStart(): void {
  if (!timer) return
  clearTimeout(timer)
  timer = null
}
