// info GPT-SoVITS 本地语音合成动作入口
// info 聚合引擎安装、音色管理与训练调用，供设置页与朗读链路使用

import type {
  GptSovitsActionRequest,
  GptSovitsActionResponse,
  GptSovitsStatusPayload,
} from '../../../../../shared/ide/gptsovits'
import type { LogicFuncProps } from '../../router'
import {
  gptSovitsDownloadState,
  inspectGptSovitsEngine,
  installGptSovitsEngine,
} from '../../../aiRuntime/inference/gptsovits/gptsovitsEngine'
import {
  callGptSovitsServer,
  ensureGptSovitsServer,
  getGptSovitsServiceStatus,
  gptSovitsNotReadyError,
  gptSovitsServiceFailure,
  refreshGptSovitsVoicesCache,
} from '../../../aiRuntime/inference/gptsovits/gptsovitsServer'
import {
  getGptSovitsSettings,
  resolveGptSovitsDataDir,
  resolveGptSovitsEngineDir,
} from '../../../aiRuntime/inference/gptsovits/gptsovitsSettings'
import {
  addGptSovitsVoice,
  listGptSovitsVoices,
  removeGptSovitsVoice,
  scanGptSovitsWeights,
  setDefaultGptSovitsVoice,
  updateGptSovitsVoice,
} from '../../../aiRuntime/inference/gptsovits/gptsovitsVoices'
import { openQuickOutputDir, playQuickSynthFile, readQuickTextFile, runQuickSynthesis } from '../../../aiRuntime/inference/gptsovits/quickSynthService'
import { applyExistingEngineDir, saveGptSovitsConfig } from './gptsovitsActionConfig'
import {
  queryTrainingDuration,
  saveTrainingRecording,
  transcribeReferenceAudio,
} from './gptsovitsActionMedia'
import { runGptSovitsServiceAction } from './gptsovitsActionService'
import { previewVoiceProfile, type VoiceProfilePreviewRequest } from './voiceProfilePreview'

/** 安装中的 Promise（避免并发重复安装） */
let installPromise: Promise<void> | null = null

/** 读取字符串负载 */
const str = (payload: Record<string, unknown> | undefined, key: string): string =>
  typeof payload?.[key] === 'string' ? (payload[key] as string) : ''

/** 读取数值负载 */
const num = (payload: Record<string, unknown> | undefined, key: string): number | undefined => {
  const value = payload?.[key]
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined
}

/** 构建聚合状态 */
async function buildStatus(): Promise<GptSovitsStatusPayload> {
  const engine = await inspectGptSovitsEngine(resolveGptSovitsEngineDir())
  const voices = await listGptSovitsVoices()
  const service = await getGptSovitsServiceStatus()
  return {
    engine,
    download: { ...gptSovitsDownloadState },
    voices,
    service: service.service,
    loaded: service.loaded,
    serviceFailure: service.service ? undefined : gptSovitsServiceFailure() || undefined,
    settings: getGptSovitsSettings(),
    dataDir: resolveGptSovitsDataDir(),
  }
}

/** 启动引擎安装（后台） */
function startEngineInstall(): void {
  if (installPromise) return
  const phase = gptSovitsDownloadState.phase
  if (phase === 'manifest' || phase === 'downloading' || phase === 'verifying' || phase === 'extracting') {
    return
  }
  installPromise = installGptSovitsEngine({ engineDir: resolveGptSovitsEngineDir() })
    .then(() => undefined)
    .catch(() => undefined)
    .finally(() => {
      installPromise = null
    })
}

/** 处理单个动作 */
export async function handleGptSovitsAction(
  requestData: LogicFuncProps<GptSovitsActionRequest, GptSovitsActionResponse>,
): Promise<GptSovitsActionResponse> {
  const body = requestData.requestBody?.body ?? { action: '' }
  const payload = body.payload ?? {}
  try {
    if (body.action.startsWith('service-')) {
      const data = await runGptSovitsServiceAction(body.action)
      if (data !== null) return { ok: true, data }
    }
    switch (body.action) {
      case 'status':
        return { ok: true, data: await buildStatus() }
      case 'engine-install':
        startEngineInstall()
        return { ok: true, data: await buildStatus() }
      case 'engine-use-dir':
        await applyExistingEngineDir(str(payload, 'engineDir'))
        return { ok: true, data: await buildStatus() }
      case 'engine-path':
        if (str(payload, 'engineDir')) {
          await applyExistingEngineDir(str(payload, 'engineDir'))
        } else {
          await saveGptSovitsConfig({ engineDir: '' })
        }
        return { ok: true, data: await buildStatus() }
      case 'scan-weights':
        return { ok: true, data: await scanGptSovitsWeights(str(payload, 'dir')) }
      case 'voices-list':
        await refreshGptSovitsVoicesCache()
        return { ok: true, data: await listGptSovitsVoices() }
      case 'voice-profile-preview': {
        // info 音色档案试听：失败降级为 ok:false（reason 透出），不抛错
        const result = await previewVoiceProfile(payload as unknown as VoiceProfilePreviewRequest)
        return result.ok ? { ok: true } : { ok: false, error: result.reason }
      }
      case 'voice-add': {
        const result = await addGptSovitsVoice({
          label: str(payload, 'label'),
          gpt: str(payload, 'gpt'),
          sovits: str(payload, 'sovits'),
          refAudio: str(payload, 'refAudio'),
          promptText: str(payload, 'promptText'),
          promptLang: str(payload, 'promptLang') || 'zh',
          textLang: str(payload, 'textLang') || 'zh',
          ...(num(payload, 'speed') !== undefined ? { speed: num(payload, 'speed') } : {}),
        })
        await refreshGptSovitsVoicesCache()
        return { ok: true, data: result }
      }
      case 'voice-update': {
        const id = str(payload, 'id')
        const patch = {
          ...(typeof payload.label === 'string' ? { label: payload.label } : {}),
          ...(typeof payload.gpt === 'string' ? { gpt: payload.gpt } : {}),
          ...(typeof payload.sovits === 'string' ? { sovits: payload.sovits } : {}),
          ...(typeof payload.refAudio === 'string' ? { refAudio: payload.refAudio } : {}),
          ...(typeof payload.promptText === 'string' ? { promptText: payload.promptText } : {}),
          ...(typeof payload.promptLang === 'string' ? { promptLang: payload.promptLang } : {}),
          ...(typeof payload.textLang === 'string' ? { textLang: payload.textLang } : {}),
        }
        const result = await updateGptSovitsVoice(id, patch)
        await refreshGptSovitsVoicesCache()
        return { ok: true, data: result }
      }
      case 'voice-remove': {
        const result = await removeGptSovitsVoice(str(payload, 'id'))
        await refreshGptSovitsVoicesCache()
        return { ok: true, data: result }
      }
      case 'voice-default': {
        const result = await setDefaultGptSovitsVoice(str(payload, 'id'))
        await refreshGptSovitsVoicesCache()
        return { ok: true, data: result }
      }
      case 'voice-preview': {
        if (!(await ensureGptSovitsServer())) throw gptSovitsNotReadyError()
        await refreshGptSovitsVoicesCache()
        const result = await callGptSovitsServer('/preview', {
          body: {
            voice: str(payload, 'id'),
            text: str(payload, 'text') || '你好，这是当前音色的试听。',
          },
          timeoutMs: 30_000,
        })
        return { ok: true, data: result }
      }
      case 'speak': {
        if (!(await ensureGptSovitsServer())) throw gptSovitsNotReadyError()
        const result = await callGptSovitsServer('/speak', {
          body: {
            text: str(payload, 'text'),
            voice: str(payload, 'voice'),
            speed: num(payload, 'speed') ?? getGptSovitsSettings().speed,
            text_lang: str(payload, 'textLang') || 'zh',
          },
          timeoutMs: 20_000,
        })
        return { ok: true, data: result }
      }
      case 'train-start': {
        if (!(await ensureGptSovitsServer())) throw gptSovitsNotReadyError()
        const result = await callGptSovitsServer('/train/start', { body: payload, timeoutMs: 30_000 })
        return { ok: true, data: result }
      }
      case 'train-status':
        return {
          ok: true,
          data: await callGptSovitsServer('/train/status', { method: 'GET', timeoutMs: 8000 }),
        }
      case 'train-log': {
        const offset = num(payload, 'offset') ?? 0
        const limit = num(payload, 'limit') ?? 400
        return {
          ok: true,
          data: await callGptSovitsServer(`/train/log?offset=${offset}&limit=${limit}`, {
            method: 'GET',
            timeoutMs: 10_000,
          }),
        }
      }
      case 'train-cancel':
        return {
          ok: true,
          data: await callGptSovitsServer('/train/cancel', { body: {}, timeoutMs: 15_000 }),
        }
      case 'train-duration':
        return {
          ok: true,
          data: await queryTrainingDuration(
            Array.isArray(payload.files) ? payload.files.map(String) : [],
          ),
        }
      case 'save-recording': {
        const path = await saveTrainingRecording(
          str(payload, 'dataBase64'),
          str(payload, 'name') || 'record.webm',
        )
        return { ok: true, data: { path } }
      }
      case 'transcribe-ref':
        return { ok: true, data: await transcribeReferenceAudio(str(payload, 'path')) }
      case 'config-save':
        await saveGptSovitsConfig(payload)
        return { ok: true, data: await buildStatus() }
      case 'quick-synthesize':
        return { ok: true, data: await runQuickSynthesis(payload) }
      case 'quick-play':
        await playQuickSynthFile(payload)
        return { ok: true, data: {} }
      case 'quick-read-text':
        return { ok: true, data: await readQuickTextFile(payload) }
      case 'quick-open-dir':
        await openQuickOutputDir(payload)
        return { ok: true, data: {} }
      default:
        return { ok: false, error: `未知动作：${body.action}` }
    }
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) }
  }
}

export default handleGptSovitsAction
