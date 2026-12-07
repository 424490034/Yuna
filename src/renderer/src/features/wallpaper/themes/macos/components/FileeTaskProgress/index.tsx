// info 壁纸窗口文件转换进度层
// info 一个任务一个进度框，展示已完成数与已用时，终态自动移除

import { useEffect, useMemo, useState } from 'react'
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
  /** 说明 */
  subtitle: string
}

// info 已用时格式化为 12s / 2m 3s
function formatElapsed(seconds: number): string {
  if (seconds < 60) return `${seconds}s`
  const minutes = Math.floor(seconds / 60)
  const rest = seconds % 60
  return `${minutes}m ${rest}s`
}

// info 壁纸窗口文件转换进度层
export function FileeTaskProgressLayer() {
  const items = useFileeTaskProgress()
  // info 秒级时钟驱动已用时刷新
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (items.length === 0) return
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [items.length])

  // info 组装展示文案
  const cards = useMemo<ProgressCardView[]>(
    () =>
      items.map((item) => {
        const elapsed = Math.max(0, Math.floor((now - item.createdAt) / 1000))
        const progressText = item.total > 1 ? `已完成 ${item.completed}/${item.total}` : '1 个文件'
        return {
          taskId: item.taskId,
          title: `${item.status === 'queued' ? '排队中' : '转换中'} · ${item.target.toUpperCase()}`,
          subtitle: `${progressText} · 已用时 ${formatElapsed(elapsed)}`,
        }
      }),
    [items, now],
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
              <ProgressSubtitle>{card.subtitle}</ProgressSubtitle>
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
