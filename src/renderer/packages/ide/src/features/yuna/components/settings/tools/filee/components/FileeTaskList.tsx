// info 转换任务列表
// info 卡片容器：标题、刷新按钮与逐任务行

import { useCallback, useState } from 'react'
import { Button, Spin } from 'antd'
import { ReloadOutlined } from '@ant-design/icons'
import type { TFunction } from '../../../../../i18n/types'
import { FileeTaskRow } from './FileeTaskRow'
import type { FileeTask } from '../filee.types'

// info 列表属性
interface FileeTaskListProps {
  /** 任务列表 */
  tasks: FileeTask[]
  /** 是否加载中 */
  loading: boolean
  /** 正在取消的任务 id */
  pendingTaskId: string | null
  /** 翻译函数 */
  t: TFunction
  /** 刷新 */
  onRefresh: () => Promise<void>
  /** 取消任务 */
  onCancel: (taskId: string) => void
  /** 在文件夹中显示产物 */
  onReveal: (filePath: string) => Promise<void>
}

// info 转换任务列表
export function FileeTaskList(props: FileeTaskListProps) {
  const { tasks, loading, pendingTaskId, t, onRefresh } = props
  const [refreshing, setRefreshing] = useState(false)

  // info 手动刷新（按钮 loading）
  const handleRefresh = useCallback(async (): Promise<void> => {
    setRefreshing(true)
    try {
      await onRefresh()
    } finally {
      setRefreshing(false)
    }
  }, [onRefresh])

  return (
    <div className="ref-settings-agent-card ref-filee-card" data-filee-block="tasks">
      <div className="ref-filee-card-head">
        <div className="ref-filee-card-title">{t('settings.filee.tasks.title')}</div>
        <Button size="small" icon={<ReloadOutlined />} loading={refreshing} onClick={() => void handleRefresh()}>
          {t('settings.filee.tasks.refresh')}
        </Button>
      </div>

      {tasks.length === 0 ? (
        <p className="ref-filee-hint">
          {loading ? <Spin size="small" /> : null} {loading ? t('settings.filee.tasks.loading') : t('settings.filee.tasks.empty')}
        </p>
      ) : (
        <div className="ref-filee-task-list">
          {tasks.map((task) => (
            <FileeTaskRow
              key={task.taskId}
              task={task}
              pending={pendingTaskId === task.taskId}
              t={t}
              onCancel={() => props.onCancel(task.taskId)}
              onReveal={props.onReveal}
            />
          ))}
        </div>
      )}
    </div>
  )
}

export default FileeTaskList
