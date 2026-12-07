// info 壁纸窗口文件转换进度层
// info 一个任务一个进度框，进行中展示、终态自动移除

import { useMemo } from 'react'
import { useFileeTaskProgress } from '../../hooks/useFileeTaskProgress'
import {
  ProgressBar,
  ProgressCard,
  ProgressRow,
  ProgressSpinner,
  ProgressStack,
  ProgressSubtitle,
  ProgressText,
  ProgressTitle,
  ProgressTrack,
} from './styles'

// info 进度框文案
interface ProgressCardView {
  /** 任务 ID */
  taskId: string
  /** 标题 */
  title: string
  /** 文件数 */
  total: number
}

// info 壁纸窗口文件转换进度层
export function FileeTaskProgressLayer() {
  const items = useFileeTaskProgress()
  // info 组装展示文案
  const cards = useMemo<ProgressCardView[]>(
    () =>
      items.map((item) => ({
        taskId: item.taskId,
        total: item.total,
        title: `${item.status === 'queued' ? '排队中' : '转换中'} · ${item.target.toUpperCase()}`,
      })),
    [items],
  )

  if (cards.length === 0) return null

  return (
    <ProgressStack role="status" aria-live="polite" aria-label="文件转换进度">
      {cards.map((card) => (
        <ProgressCard key={card.taskId}>
          <ProgressRow>
            <ProgressSpinner />
            <ProgressText>
              <ProgressTitle>{card.title}</ProgressTitle>
              <ProgressSubtitle>{card.total} 个文件</ProgressSubtitle>
            </ProgressText>
          </ProgressRow>
          <ProgressTrack>
            <ProgressBar />
          </ProgressTrack>
        </ProgressCard>
      ))}
    </ProgressStack>
  )
}
