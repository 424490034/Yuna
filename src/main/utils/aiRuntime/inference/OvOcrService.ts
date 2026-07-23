import { execSync } from 'node:child_process'

import { FileProcessorHandler, OcrResult, MarkdownResult, ProgressCallback } from './FileProcessorHandler'
import { FileProcessorFeature } from './FileProcessorHandler'
import { aiLogger } from '../../logger'

/**
 * OpenVINO OCR 服务
 * 基于 OpenVINO 的本地 OCR 推理引擎
 * 自动检测 OpenVINO 运行时是否可用，不可用时不在页面显示
 */
export class OvOcrService implements FileProcessorHandler {
  readonly id = 'ovocr'
  readonly supportedFeatures: FileProcessorFeature[] = [
    'image_to_text',
  ]

  // 缓存检测结果，避免重复调用
  private _available: boolean | null = null

  isAvailable(): boolean {
    if (this._available !== null) return this._available

    // 尝试检测 OpenVINO 运行时
    try {
      // 1. 检查 Node.js 版 openvino-node 模块
      try {
        require.resolve('openvino-node')
        this._available = true
        aiLogger.info('[OvOcrService] OpenVINO Node.js bindings detected')
        return true
      } catch {
        // openvino-node 模块未安装
      }

      // 2. 检查 Python 版 openvino 包
      try {
        execSync('python3 -c "import openvino; print(openvino.__version__)"', {
          stdio: 'pipe',
          timeout: 5000,
          windowsHide: true,
        })
        this._available = true
        aiLogger.info('[OvOcrService] OpenVINO Python package detected')
        return true
      } catch {
        // Python 包也未安装
      }

      // 3. Windows 下检查系统安装的 OpenVINO
      if (process.platform === 'win32') {
        try {
          execSync('where ovino_runtime_check 2>nul || echo not_found', {
            stdio: 'pipe',
            timeout: 3000,
            windowsHide: true,
          })
          this._available = true
          aiLogger.info('[OvOcrService] OpenVINO system installation detected')
          return true
        } catch {
          // 系统安装也未找到
        }
      }

      this._available = false
      aiLogger.info('[OvOcrService] OpenVINO runtime not found, service unavailable')
      return false
    } catch (error) {
      aiLogger.error('[OvOcrService] Error detecting OpenVINO runtime:', error)
      this._available = false
      return false
    }
  }

  async imageToText(
    _filePath: string,
    _options?: Record<string, unknown>,
  ): Promise<OcrResult> {
    // OpenVINO OCR 尚未集成，需配置 OpenVINO 运行时
    throw new Error('OpenVINO OCR is not yet configured. Please ensure OpenVINO runtime is installed.')
  }

  async documentToMarkdown(
    _filePath: string,
    _options?: Record<string, unknown>,
    _signal?: AbortSignal,
    _onProgress?: ProgressCallback,
  ): Promise<MarkdownResult> {
    // OpenVINO 文档解析尚未集成，需配置 OpenVINO 运行时
    throw new Error('OpenVINO document parsing is not yet configured. Please ensure OpenVINO runtime is installed.')
  }
}