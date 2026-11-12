// info GPT-SoVITS 启动后延迟拉起
// info 仅在已安装引擎且当前朗读模型选择 GPT-SoVITS 时执行，避免无谓占用显存

import { resolveVoiceTtsSettings } from '../../ide/voice/voiceSettingsCore'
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
        const voice = resolveVoiceTtsSettings()
        if (voice.ttsEngine !== 'local' || voice.localTtsModel !== 'gptsovits') return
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
