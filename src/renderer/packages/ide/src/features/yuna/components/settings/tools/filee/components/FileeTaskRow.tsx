// info 转换任务单行
// info 展示任务类型、状态、目标与源文件数量，可展开逐文件结果并取消/显示产物

import { useCallback, useState } from 'react'
import { Button } from 'antd'
import { DownOutlined, FolderOpenOutlined, StopOutlined, UpOutlined } from '@ant-design/icons'
import type { TFunction } from '../../../../../i18n/types'
import { formatTimestamp, taskStatusClass } from '../fileeFormat'
import type { FileeTask, FileeTaskStatus } from '../filee.types'

// info 任务状态文案 key
const STATUS_KEY: Record<FileeTaskStatus, string> = {
  queued: 'settings.filee.tasks.status.queued',
  running: 'settings.filee.tasks.status.running',
  done: 'settings.filee.tasks.status.done',
  error: 'settings.filee.tasks.status.error',
  cancelled: 'settings.filee.tasks.status.cancelled',
}

// info 任务行属性
interface FileeTaskRowProps {
  /** 任务记录 */
  task: FileeTask
  /** 是否取消中 */
  pending: boolean
  /** 翻译函数 */
  t: TFunction
  /** 取消任务 */
  onCancel: () => void
  /** 在文件夹中显示产物 */
  onReveal: (filePath: string) => Promise<void>
}

// info 转换任务行
export function FileeTaskRow(props: FileeTaskRowProps) {
  const { task, pending, t, onReveal } = props
  const [expanded, setExpanded] = useState(false)
  const [revealing, setRevealing] = useState(false)
  const canCancel = task.status === 'queued' || task.status === 'running'

  // info 切换结果展开
  const toggleExpanded = useCallback(() => setExpanded((prev) => !prev), [])

  // info 在文件夹中显示产物（按钮 loading）
  const handleReveal = useCallback(
    async (filePath: string): Promise<void> => {
      setRevealing(true)
      try {
        await onReveal(filePath)
      } finally {
        setRevealing(false)
      }
    },
    [onReveal],
  )

  return (
    <div className="ref-filee-task-row" data-task-id={task.taskId}>
      <div className="ref-filee-task-head">
        <span className="ref-filee-tag">{t(`settings.filee.tasks.kind.${task.kind}`)}</span>
        <span className="ref-filee-task-target" title={task.target}>
          {task.target}
        </span>
        <span className={taskStatusClass(task.status)}>{t(STATUS_KEY[task.status])}</span>
        {task.kind === 'watch' ? (
          <span className="ref-filee-hint ref-filee-task-folder" title={task.sources[0]}>
            {task.sources[0]}
          </span>
        ) : (
          <span className="ref-filee-hint">{t('settings.filee.tasks.sources', { count: task.sources.length })}</span>
        )}
        <span className="ref-filee-hint">{formatTimestamp(task.createdAt)}</span>
      </div>

      {task.error ? <p className="ref-filee-error">{task.error}</p> : null}

      <div className="ref-filee-task-actions">
        {task.results.length > 0 ? (
          <Button size="small" type="text" icon={expanded ? <UpOutlined /> : <DownOutlined />} onClick={toggleExpanded}>
            {expanded ? t('settings.filee.tasks.collapse') : t('settings.filee.tasks.expand')}
          </Button>
        ) : null}
        {canCancel ? (
          <Button danger size="small" icon={<StopOutlined />} loading={pending} onClick={props.onCancel}>
            {t('settings.filee.tasks.cancel')}
          </Button>
        ) : null}
      </div>

      {expanded ? (
        <ul className="ref-filee-result-list">
          {task.results.map((result) => (
            <li key={result.source} className="ref-filee-result-item">
              <span className="ref-filee-result-source" title={result.source}>
                {result.source}
              </span>
              {result.error ? (
                <span className="ref-filee-error">{t('settings.filee.tasks.resultFail')}：{result.error}</span>
              ) : (
                <span className="ref-filee-result-ok">
                  <span className="ref-filee-result-output" title={result.output}>
                    {result.output ?? '—'}
                  </span>
                  {result.output ? (
                    <Button
                      size="small"
                      type="text"
                      icon={<FolderOpenOutlined />}
                      loading={revealing}
                      onClick={() => void handleReveal(result.output as string)}
                    >
                      {t('settings.filee.tasks.reveal')}
                    </Button>
                  ) : null}
                </span>
              )}
              {result.clean ? (
                <span className="ref-filee-hint">
                  {result.clean.applied
                    ? t('settings.filee.tasks.cleanApplied', {
                        stage: t(`settings.filee.tasks.cleanStage.${result.clean.stage}`),
                      })
                    : t('settings.filee.tasks.cleanSkipped', { reason: result.clean.error ?? '' })}
                </span>
              ) : null}
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  )
}

export default FileeTaskRow
