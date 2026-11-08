// info 文件转换表单
// info 支持格式转换与预设操作两种模式，选择源文件/目标/输出目录/质量并提交

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Button, InputNumber, Segmented, Select } from 'antd'
import { FileAddOutlined, FolderOpenOutlined } from '@ant-design/icons'
import type { TFunction } from '../../../../../i18n/types'
import {
  FILEE_PRESETS,
  buildTargetOptions,
  presetAcceptsSource,
  supportsQuality,
} from '../fileeFormat'
import { useFileeFormats } from '../hooks/useFileeFormats'
import { useFileePick } from '../hooks/useFileePick'
import type { FileeConvertBody } from '../filee.types'

// info 转换模式
type ConvertMode = 'format' | 'preset'

// info 表单属性
interface FileeConvertFormProps {
  /** CLI 是否就绪 */
  cliReady: boolean
  /** 是否提交中 */
  submitting: boolean
  /** 翻译函数 */
  t: TFunction
  /** 提交转换（返回是否成功） */
  onSubmit: (body: FileeConvertBody) => Promise<boolean>
}

// info 文件转换表单
export function FileeConvertForm(props: FileeConvertFormProps) {
  const { cliReady, submitting, t, onSubmit } = props
  const [mode, setMode] = useState<ConvertMode>('format')
  const [sources, setSources] = useState<string[]>([])
  const [target, setTarget] = useState<string>('')
  const [presetId, setPresetId] = useState<string>('')
  const [outputDir, setOutputDir] = useState<string>('')
  const [quality, setQuality] = useState<number | null>(null)
  const formatsController = useFileeFormats()
  const { pickFiles, pickDirectory, picking } = useFileePick()
  // info 最新格式加载函数引用，供挂载 effect 持有
  const loadFormatsRef = useRef(formatsController.load)
  loadFormatsRef.current = formatsController.load

  // info 挂载时加载全量格式清单
  useEffect(() => {
    void loadFormatsRef.current().catch(() => undefined)
  }, [])

  // info 当前预设定义
  const preset = useMemo(
    () => FILEE_PRESETS.find((item) => item.id === presetId) ?? null,
    [presetId],
  )
  // info 目标格式分组选项
  const targetOptions = useMemo(
    () => buildTargetOptions(formatsController.writableFormats, formatsController.targets),
    [formatsController.writableFormats, formatsController.targets],
  )
  // info 预设选项
  const presetOptions = useMemo(
    () => FILEE_PRESETS.map((item) => ({ label: t(item.labelKey), value: item.id })),
    [t],
  )
  // info 源文件选择过滤条件
  const sourceFilters = useMemo(() => {
    if (mode !== 'preset' || !preset || preset.extensions.length === 0) return undefined
    return [{ name: t('settings.filee.convert.sources'), extensions: preset.extensions }]
  }, [mode, preset, t])

  // info 选择源文件
  const handlePickSources = useCallback(async (): Promise<void> => {
    const multi = mode === 'preset' ? Boolean(preset?.multiple) : true
    const picked = await pickFiles({
      title: t('settings.filee.convert.selectFiles'),
      multi,
      filters: sourceFilters,
    })
    if (picked.length === 0) return
    const next = mode === 'preset' && !preset?.multiple ? picked.slice(0, 1) : picked
    setSources(next)
    void formatsController.load(next).catch(() => undefined)
  }, [formatsController, mode, pickFiles, preset, sourceFilters, t])

  // info 选择输出目录
  const handlePickOutputDir = useCallback(async (): Promise<void> => {
    const dir = await pickDirectory(t('settings.filee.convert.outputDir'))
    if (dir) setOutputDir(dir)
  }, [pickDirectory, t])

  // info 切换模式时清理不兼容状态
  const handleModeChange = useCallback((next: ConvertMode) => {
    setMode(next)
    setSources([])
    setTarget('')
    setPresetId('')
  }, [])

  // info 切换预设时清理不兼容源文件
  const handlePresetChange = useCallback(
    (nextId: string) => {
      setPresetId(nextId)
      const nextPreset = FILEE_PRESETS.find((item) => item.id === nextId)
      if (!nextPreset) return
      const filtered = sources.filter((file) => presetAcceptsSource(nextPreset, file))
      const limited = nextPreset.multiple ? filtered : filtered.slice(0, 1)
      if (limited.length !== sources.length) setSources(limited)
    },
    [sources],
  )

  // info 提交转换
  const handleSubmit = useCallback(async (): Promise<void> => {
    const isPreset = mode === 'preset'
    const body: FileeConvertBody = {
      sources,
      target: isPreset ? presetId : target,
      outputDir: outputDir || undefined,
      quality: !isPreset && supportsQuality(target) && quality ? quality : undefined,
    }
    const ok = await onSubmit(body)
    if (ok) {
      setSources([])
      setTarget('')
      setPresetId('')
      setOutputDir('')
      setQuality(null)
    }
  }, [mode, onSubmit, outputDir, presetId, quality, sources, target])

  // info 源文件提示文案
  const sourceHint = useMemo(() => {
    if (mode !== 'preset') return t('settings.filee.convert.sourceHint.multi')
    if (!preset) return t('settings.filee.convert.sourceHint.multi')
    if (preset.extensions.length === 0) return t('settings.filee.convert.sourceHint.any')
    return t('settings.filee.convert.sourceHint.preset', { exts: preset.extensions.join(' / ') })
  }, [mode, preset, t])

  // info 提交可用性
  const canSubmit =
    cliReady &&
    !submitting &&
    sources.length > 0 &&
    (mode === 'preset' ? Boolean(presetId) : Boolean(target))

  return (
    <div className="ref-settings-agent-card ref-filee-card" data-filee-block="convert">
      <div className="ref-filee-card-head">
        <div className="ref-filee-card-title">{t('settings.filee.convert.title')}</div>
        <Segmented
          size="small"
          value={mode}
          onChange={(value) => handleModeChange(value as ConvertMode)}
          options={[
            { label: t('settings.filee.convert.mode.format'), value: 'format' },
            { label: t('settings.filee.convert.mode.preset'), value: 'preset' },
          ]}
        />
      </div>

      {!cliReady ? <p className="ref-filee-error">{t('settings.filee.convert.needCli')}</p> : null}

      <div className="ref-filee-field">
        <span className="ref-filee-field-label">{t('settings.filee.convert.sources')}</span>
        <span className="ref-filee-field-value">
          {sources.length > 0
            ? t('settings.filee.convert.selectedCount', { count: sources.length })
            : sourceHint}
        </span>
        <Button size="small" icon={<FileAddOutlined />} loading={picking} disabled={!cliReady} onClick={() => void handlePickSources()}>
          {t('settings.filee.convert.selectFiles')}
        </Button>
        {sources.length > 0 ? (
          <Button size="small" onClick={() => setSources([])}>
            {t('settings.filee.convert.clearFiles')}
          </Button>
        ) : null}
      </div>

      {mode === 'format' ? (
        <div className="ref-filee-field">
          <span className="ref-filee-field-label">{t('settings.filee.convert.target')}</span>
          <Select
            className="ref-filee-select"
            size="small"
            showSearch
            optionFilterProp="label"
            placeholder={t('settings.filee.convert.targetPlaceholder')}
            value={target || undefined}
            disabled={!cliReady || formatsController.loading}
            loading={formatsController.loading}
            options={targetOptions}
            onChange={(value) => setTarget(value)}
          />
          {formatsController.loading ? (
            <span className="ref-filee-hint">{t('settings.filee.convert.loadingFormats')}</span>
          ) : null}
        </div>
      ) : (
        <div className="ref-filee-field">
          <span className="ref-filee-field-label">{t('settings.filee.convert.preset')}</span>
          <Select
            className="ref-filee-select"
            size="small"
            placeholder={t('settings.filee.convert.presetPlaceholder')}
            value={presetId || undefined}
            disabled={!cliReady}
            options={presetOptions}
            onChange={handlePresetChange}
          />
        </div>
      )}

      <div className="ref-filee-field">
        <span className="ref-filee-field-label">{t('settings.filee.convert.outputDir')}</span>
        <span className="ref-filee-field-value" title={outputDir}>
          {outputDir || t('settings.filee.convert.outputDirPlaceholder')}
        </span>
        <Button size="small" icon={<FolderOpenOutlined />} loading={picking} disabled={!cliReady} onClick={() => void handlePickOutputDir()}>
          {t('settings.filee.convert.selectDir')}
        </Button>
      </div>

      {mode === 'format' && supportsQuality(target) ? (
        <div className="ref-filee-field">
          <span className="ref-filee-field-label">{t('settings.filee.convert.quality')}</span>
          <InputNumber
            size="small"
            min={1}
            max={100}
            value={quality}
            disabled={!cliReady}
            onChange={(value) => setQuality(typeof value === 'number' ? value : null)}
          />
        </div>
      ) : null}

      <div className="ref-filee-actions">
        <Button type="primary" size="small" loading={submitting} disabled={!canSubmit} onClick={() => void handleSubmit()}>
          {t('settings.filee.convert.submit')}
        </Button>
      </div>
    </div>
  )
}

export default FileeConvertForm
