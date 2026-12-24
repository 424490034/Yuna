/**
 * Filee 面板格式化纯函数测试
 * 覆盖：字节/速率/剩余时间/时间戳文案、引擎名映射、状态徽标类名、扩展名与预设约束
 */

import {
  FILEE_PRESETS,
  cliStatusClass,
  engineLabel,
  engineStatusClass,
  fileExtension,
  formatBytes,
  formatEta,
  formatSpeed,
  formatTimestamp,
  isActiveTaskStatus,
  presetAcceptsSource,
  taskStatusClass,
} from '../../../../../../../../../agent-chat/src/components/settings/tools/filee/fileeFormat'
import type { TFunction } from '../../../../../../../../../agent-chat/src/i18n/types'

// info 翻译桩：输出 key 与参数，便于断言
const t = ((key: string, params?: Record<string, unknown>) =>
  params ? `${key}:${JSON.stringify(params)}` : key) as unknown as TFunction

describe('formatBytes', () => {
  it('小于 1024 显示 B', () => {
    expect(formatBytes(512)).toBe('512 B')
  })

  it('MB 与 GB 分级', () => {
    expect(formatBytes(5 * 1024 * 1024)).toBe('5.0 MB')
    expect(formatBytes(2 * 1024 * 1024 * 1024)).toBe('2.00 GB')
  })

  it('缺省显示占位符', () => {
    expect(formatBytes(undefined)).toBe('—')
  })
})

describe('formatSpeed', () => {
  it('KB/s 与 MB/s', () => {
    expect(formatSpeed(2048)).toBe('2 KB/s')
    expect(formatSpeed(2 * 1024 * 1024)).toBe('2.0 MB/s')
  })

  it('非正值显示占位符', () => {
    expect(formatSpeed(0)).toBe('—')
    expect(formatSpeed(undefined)).toBe('—')
  })
})

describe('formatEta', () => {
  it('小于一分钟用秒', () => {
    expect(formatEta(30, t)).toContain('settings.filee.etaSeconds')
    expect(formatEta(30, t)).toContain('30')
  })

  it('大于等于一分钟用分钟', () => {
    expect(formatEta(120, t)).toContain('settings.filee.etaMinutes')
    expect(formatEta(120, t)).toContain('2')
  })

  it('非法值显示占位符', () => {
    expect(formatEta(-1, t)).toBe('—')
    expect(formatEta(undefined, t)).toBe('—')
  })
})

describe('formatTimestamp', () => {
  it('输出 YYYY-MM-DD HH:mm 形状', () => {
    expect(formatTimestamp(Date.now())).toMatch(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/)
  })

  it('缺省显示占位符', () => {
    expect(formatTimestamp(undefined)).toBe('—')
  })
})

describe('engineLabel', () => {
  it('已知引擎返回规范名称', () => {
    expect(engineLabel('libreoffice')).toBe('LibreOffice')
    expect(engineLabel('ffmpeg')).toBe('FFmpeg')
  })

  it('未知引擎首字母大写', () => {
    expect(engineLabel('custom')).toBe('Custom')
  })
})

describe('状态徽标类名', () => {
  it('CLI 状态映射', () => {
    expect(cliStatusClass('ready')).toContain('connected')
    expect(cliStatusClass('downloading')).toContain('connecting')
    expect(cliStatusClass('error')).toContain('error')
    expect(cliStatusClass('not_installed')).toContain('not-started')
  })

  it('引擎状态映射', () => {
    expect(engineStatusClass('installed')).toContain('connected')
    expect(engineStatusClass('owncopy')).toContain('stopped')
    expect(engineStatusClass('notinstalled')).toContain('not-started')
  })

  it('任务状态映射', () => {
    expect(taskStatusClass('done')).toContain('connected')
    expect(taskStatusClass('running')).toContain('connecting')
    expect(taskStatusClass('queued')).toContain('connecting')
    expect(taskStatusClass('error')).toContain('error')
    expect(taskStatusClass('cancelled')).toContain('stopped')
  })
})

describe('isActiveTaskStatus', () => {
  it('仅 queued/running 为活动态', () => {
    expect(isActiveTaskStatus('queued')).toBe(true)
    expect(isActiveTaskStatus('running')).toBe(true)
    expect(isActiveTaskStatus('done')).toBe(false)
    expect(isActiveTaskStatus('error')).toBe(false)
    expect(isActiveTaskStatus('cancelled')).toBe(false)
  })
})

describe('fileExtension', () => {
  it('兼容 Windows 与 POSIX 路径', () => {
    expect(fileExtension('D:\\docs\\a.PNG')).toBe('png')
    expect(fileExtension('/home/u/a.tar.gz')).toBe('gz')
  })

  it('无扩展名返回空串', () => {
    expect(fileExtension('D:\\docs\\README')).toBe('')
  })
})

describe('presetAcceptsSource', () => {
  it('merge-pdf 仅接受 PDF', () => {
    const preset = FILEE_PRESETS.find((item) => item.id === 'merge-pdf')
    expect(preset).toBeDefined()
    expect(presetAcceptsSource(preset!, 'a.pdf')).toBe(true)
    expect(presetAcceptsSource(preset!, 'a.png')).toBe(false)
  })

  it('zip-all 接受任意文件', () => {
    const preset = FILEE_PRESETS.find((item) => item.id === 'zip-all')
    expect(presetAcceptsSource(preset!, 'a.png')).toBe(true)
  })

  it('extract 仅接受归档', () => {
    const preset = FILEE_PRESETS.find((item) => item.id === 'extract')
    expect(presetAcceptsSource(preset!, 'a.zip')).toBe(true)
    expect(presetAcceptsSource(preset!, 'a.pdf')).toBe(false)
  })
})
