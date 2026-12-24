// 巡检胶囊展示逻辑测试
import { describe, expect, it } from '@jest/globals'
import { formatPatrolCheckedAt, patrolCapsuleView } from '../teamPatrolCapsule'
import type { TeamPatrolState } from '../../types'

// 固定「现在」，让相对时间断言稳定
const NOW = 1_800_000_000_000

describe('formatPatrolCheckedAt', () => {
  it('按间隔给出人可读文案，越界回退完整时间', () => {
    expect(formatPatrolCheckedAt(NOW - 20_000, NOW)).toBe('刚刚')
    expect(formatPatrolCheckedAt(NOW - 5 * 60_000, NOW)).toBe('5 分钟前')
    expect(formatPatrolCheckedAt(NOW - 3 * 3_600_000, NOW)).toBe('3 小时前')
    expect(formatPatrolCheckedAt(NOW - 2 * 86_400_000, NOW)).toBe('2 天前')
    expect(formatPatrolCheckedAt(NOW - 10 * 86_400_000, NOW)).toBe(new Date(NOW - 10 * 86_400_000).toLocaleString())
  })

  it('非法与未来时间安全处理', () => {
    expect(formatPatrolCheckedAt(0, NOW)).toBe('')
    expect(formatPatrolCheckedAt(Number.NaN, NOW)).toBe('')
    // 未来时间（时钟偏差）：直接展示完整时间
    expect(formatPatrolCheckedAt(NOW + 60_000, NOW)).toBe(new Date(NOW + 60_000).toLocaleString())
  })
})

describe('patrolCapsuleView', () => {
  it('团队未开启或还没有巡检结果时不显示', () => {
    const patrol: TeamPatrolState = { alerts: ['无主待认领：task-1「标题」'], checkedAt: NOW }
    expect(patrolCapsuleView({ patrol, teamEnabled: false }).visible).toBe(false)
    expect(patrolCapsuleView({ patrol: undefined, teamEnabled: true }).visible).toBe(false)
  })

  it('有告警时显示计数与明细行', () => {
    const patrol: TeamPatrolState = {
      alerts: ['进行中停滞：task-1（member-2）已 3600 秒未更新', '依赖阻塞：task-3「验收」等待 task-1'],
      checkedAt: NOW - 120_000,
    }
    const v = patrolCapsuleView({ patrol, teamEnabled: true, now: NOW })
    expect(v.visible).toBe(true)
    expect(v.hasAlerts).toBe(true)
    expect(v.label).toBe('巡检 · 2 项待关注')
    expect(v.detailLines).toHaveLength(2)
    expect(v.checkedLabel).toBe('2 分钟前')
  })

  it('无告警时显示正常态与兜底明细', () => {
    const patrol: TeamPatrolState = { alerts: [], checkedAt: NOW - 30_000 }
    const v = patrolCapsuleView({ patrol, teamEnabled: true })
    expect(v.visible).toBe(true)
    expect(v.hasAlerts).toBe(false)
    expect(v.label).toBe('巡检正常')
    expect(v.detailLines).toEqual(['任务板一切正常'])
  })
})
