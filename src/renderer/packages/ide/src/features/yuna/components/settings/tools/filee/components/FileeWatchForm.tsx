// info 文件夹监听表单
// info 选择监听文件夹与目标格式，可选转换后移走原文件并启动监听

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Button, Select, Switch } from 'antd'
import { FolderOpenOutlined, PlayCircleOutlined } from '@ant-design/icons'
import type { TFunction } from '../../../../../i18n/types'
import { buildTargetOptions } from '../fileeFormat'
import { useFileeFormats } from '../hooks/useFileeFormats'
import { useFileePick } from '../hooks/useFileePick'
import type { FileeWatchBody } from '../filee.types'

// info 表单属性
interface FileeWatchFormProps {
  /** CLI 是否就绪 */
  cliReady: boolean
  /** 是否提交中 */
  submitting: boolean
  /** 翻译函数 */
  t: TFunction
  /** 提交监听 */
  onSubmit: (body: FileeWatchBody) => Promise<void>
}

// info 文件夹监听表单
export function FileeWatchForm(props: FileeWatchFormProps) {
  const { cliReady, submitting, t, onSubmit } = props
  const [folder, setFolder] = useState('')
  const [target, setTarget] = useState('')
  const [moveOriginals, setMoveOriginals] = useState(false)
  const formatsController = useFileeFormats()
  const { pickDirectory, picking } = useFileePick()

  // info 最新格式加载函数引用，供挂载 effect 持有
  const loadFormatsRef = useRef(formatsController.load)
  loadFormatsRef.current = formatsController.load

  // info 挂载时加载格式清单
  useEffect(() => {
    void loadFormatsRef.current().catch(() => undefined)
  }, [])

  // info 目标格式分组选项
  const targetOptions = useMemo(
    () => buildTargetOptions(formatsController.writableFormats, []),
    [formatsController.writableFormats],
  )

  // info 选择监听文件夹
  const handlePickFolder = useCallback(async (): Promise<void> => {
    const dir = await pickDirectory(t('settings.filee.watch.selectFolder'))
    if (dir) setFolder(dir)
  }, [pickDirectory, t])

  // info 提交监听
  const handleSubmit = useCallback(async (): Promise<void> => {
    await onSubmit({ folder, target, moveOriginals })
  }, [folder, moveOriginals, onSubmit, target])

  // info 提交可用性
  const canSubmit = cliReady && !submitting && Boolean(folder) && Boolean(target)

  return (
    <div className="ref-settings-agent-card ref-filee-card" data-filee-block="watch">
      <div className="ref-filee-card-head">
        <div className="ref-filee-card-title">{t('settings.filee.watch.title')}</div>
      </div>
      <p className="ref-filee-card-desc">{t('settings.filee.watch.desc')}</p>

      {!cliReady ? <p className="ref-filee-error">{t('settings.filee.convert.needCli')}</p> : null}

      <div className="ref-filee-field">
        <span className="ref-filee-field-label">{t('settings.filee.watch.folder')}</span>
        <span className="ref-filee-field-value" title={folder}>
          {folder || t('settings.filee.watch.needFolder')}
        </span>
        <Button size="small" icon={<FolderOpenOutlined />} loading={picking} disabled={!cliReady} onClick={() => void handlePickFolder()}>
          {t('settings.filee.watch.selectFolder')}
        </Button>
      </div>

      <div className="ref-filee-field">
        <span className="ref-filee-field-label">{t('settings.filee.watch.target')}</span>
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
      </div>

      <div className="ref-filee-field">
        <span className="ref-filee-field-label">{t('settings.filee.watch.moveOriginals')}</span>
        <Switch size="small" checked={moveOriginals} disabled={!cliReady} onChange={setMoveOriginals} />
      </div>

      <div className="ref-filee-actions">
        <Button
          type="primary"
          size="small"
          icon={<PlayCircleOutlined />}
          loading={submitting}
          disabled={!canSubmit}
          onClick={() => void handleSubmit()}
        >
          {t('settings.filee.watch.start')}
        </Button>
      </div>
    </div>
  )
}

export default FileeWatchForm
