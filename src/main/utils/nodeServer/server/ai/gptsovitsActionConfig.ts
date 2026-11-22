// info GPT-SoVITS 引擎目录与运行配置写入
// info 目录必须先通过整合包校验，避免写入不可用路径

import fs from 'node:fs'

import {
  inspectGptSovitsEngine,
} from '../../../aiRuntime/inference/gptsovits/gptsovitsEngine'
import { callGptSovitsServer } from '../../../aiRuntime/inference/gptsovits/gptsovitsServer'
import { updateGptSovitsSettings } from '../../../aiRuntime/inference/gptsovits/gptsovitsSettings'
import { saveIdleUnloadSec } from '../../../aiRuntime/inference/gptsovits/gptsovitsVoices'

/** 读取数值负载 */
function num(payload: Record<string, unknown>, key: string): number | undefined {
  const value = payload[key]
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined
}

/**
 * 校验并使用已有整合包目录
 * @param dir 用户选择的目录
 */
export async function applyExistingEngineDir(dir: string): Promise<void> {
  if (!dir || !fs.existsSync(dir)) throw new Error('引擎目录不存在')
  const info = await inspectGptSovitsEngine(dir)
  if (!fs.existsSync(info.repoPath) || !fs.existsSync(`${info.repoPath}/GPT_SoVITS`)) {
    throw new Error('目录缺少 GPT_SoVITS，请选择完整整合包目录')
  }
  if (!fs.existsSync(info.pythonPath)) {
    throw new Error('目录缺少 runtime 下的 python')
  }
  if (!info.installed) {
    await fs.promises.writeFile(
      `${dir}/.complete.json`,
      JSON.stringify({ version: 'external', installedAt: new Date().toISOString() }),
      'utf8',
    )
  }
  updateGptSovitsSettings({ engineDir: dir })
}

/**
 * 保存运行配置（引擎目录非空时先校验）
 * @param payload 动作负载
 */
export async function saveGptSovitsConfig(payload: Record<string, unknown>): Promise<void> {
  const engineDir = typeof payload.engineDir === 'string' ? payload.engineDir.trim() : undefined
  if (engineDir !== undefined && engineDir !== '') {
    await applyExistingEngineDir(engineDir)
  }
  const idle = num(payload, 'idleUnloadSec')
  updateGptSovitsSettings({
    ...(num(payload, 'speed') !== undefined ? { speed: num(payload, 'speed') } : {}),
    ...(idle !== undefined ? { idleUnloadSec: idle } : {}),
    ...(engineDir !== undefined ? { engineDir } : {}),
    ...(typeof payload.dataDir === 'string' ? { dataDir: payload.dataDir } : {}),
    ...(typeof payload.logPath === 'string' ? { logPath: payload.logPath } : {}),
    ...(typeof payload.pythonPath === 'string' ? { pythonPath: payload.pythonPath } : {}),
    ...(typeof payload.serverScript === 'string' ? { serverScript: payload.serverScript } : {}),
    ...(typeof payload.repoPath === 'string' ? { repoPath: payload.repoPath } : {}),
    ...(typeof payload.downloadBase === 'string' ? { downloadBase: payload.downloadBase } : {}),
    ...(typeof payload.baseURL === 'string' ? { baseURL: payload.baseURL } : {}),
    ...(typeof payload.autoStart === 'boolean' ? { autoStart: payload.autoStart } : {}),
    ...(typeof payload.autoDownload === 'boolean' ? { autoDownload: payload.autoDownload } : {}),
    ...(typeof payload.quickOutputDir === 'string' ? { quickOutputDir: payload.quickOutputDir } : {}),
  })
  if (idle !== undefined) {
    await saveIdleUnloadSec(idle)
    await callGptSovitsServer('/config', {
      body: { idle_unload_sec: idle },
      timeoutMs: 10_000,
    }).catch(() => undefined)
  }
}
