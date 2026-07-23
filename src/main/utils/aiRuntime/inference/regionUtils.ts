// info 区域检测工具函数
// 检测当前环境是否在中国大陆区域，用于镜像源选择
// 检测优先级：1. Electron app.getLocale()  2. 系统 locale  3. 时区

import { aiLogger } from '../../logger'

/** 缓存检测结果，避免重复计算 */
let _cached: boolean | null = null

/** Electron app.getLocale() 的缓存值（模块初始化时异步获取） */
let _electronLocale: string | undefined

// 模块初始化时异步获取 Electron locale（不阻塞同步调用）
if (process.versions.electron) {
  import('electron').then((mod) => {
    _electronLocale = mod.app.getLocale()
  }).catch(() => {
    // 非 Electron 环境，忽略
  })
}

/**
 * 检测当前环境是否在中国大陆区域
 * 多层检测保证准确性：
 *   1. Electron 环境：app.getLocale() 读取 OS 语言区域设置
 *   2. 系统 locale：Intl.DateTimeFormat 的 locale 字段
 *   3. 时区：Asia/Shanghai（仅限中国大陆使用）
 *   4. 环境变量：FORCE_CHINA_REGION=1 可强制启用
 */
export function isInChina(): boolean {
  if (_cached !== null) return _cached

  // 0. 环境变量覆盖（开发/测试用）
  if (process.env.FORCE_CHINA_REGION === '1') {
    _cached = true
    return true
  }
  if (process.env.FORCE_CHINA_REGION === '0') {
    _cached = false
    return false
  }

  // 1. Electron 环境：app.getLocale() 读取 OS 区域设置
  if (_electronLocale) {
    if (_electronLocale === 'zh-CN' || _electronLocale === 'zh' || _electronLocale.startsWith('zh-')) {
      _cached = true
      return true
    }
    // 如果 Electron 明确返回非中文 locale，则大概率不在中国
    if (!_electronLocale.startsWith('zh')) {
      _cached = false
      return false
    }
  }

  // 2. 系统 locale 检测
  try {
    const locale = Intl.DateTimeFormat().resolvedOptions().locale
    if (locale === 'zh-CN' || locale.startsWith('zh-CN') || locale.startsWith('zh_Hans')) {
      _cached = true
      return true
    }
    // 非中文 locale 则不在中国
    if (locale && !locale.startsWith('zh')) {
      _cached = false
      return false
    }
  } catch {
    // 忽略错误，继续下一项检测
  }

  // 3. 时区检测（回退）
  try {
    const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone
    if (timezone === 'Asia/Shanghai') {
      _cached = true
      return true
    }
  } catch {
    // 忽略错误
  }

  _cached = false
  return false
}

/** 重置缓存（仅测试用） */
export function resetIsInChinaCache(): void {
  _cached = null
}

/** 记录检测结果日志 */
export function logChinaRegion(): void {
  aiLogger.info(`[region] isInChina=${isInChina()}, locale=${Intl.DateTimeFormat().resolvedOptions().locale}, timezone=${Intl.DateTimeFormat().resolvedOptions().timeZone}`)
}