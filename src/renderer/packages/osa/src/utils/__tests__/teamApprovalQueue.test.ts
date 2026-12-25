// 待审批聚合纯逻辑测试
import { describe, expect, it } from '@jest/globals'
import { approvalQueue, approvalTitle, formatApprovalWait, isPendingApproval, pendingApprovalCount } from '../teamApprovalQueue'
import type { Approval } from '../../types'

// 固定「现在」，让等待时长断言稳定
const NOW = 1_800_000_000_000

// 造一张审批卡：必填字段给默认值，测试里只覆盖展示逻辑用到的字段
const card = (extra: Partial<Approval> & Pick<Approval, 'id' | 'chat_id' | 'ts'>): Approval => ({
  task_id: 7, bot_id: 3, tool: 'shell', goal: '整理文件', args: '{}', ...extra,
})

describe('isPendingApproval', () => {
  it('只有 status 为 pending 的卡算待审批，处理过的不算', () => {
    expect(isPendingApproval(card({ id: 1, chat_id: 5, ts: NOW / 1000, status: 'pending' }))).toBe(true)
    expect(isPendingApproval(card({ id: 2, chat_id: 5, ts: NOW / 1000, status: 'approved' }))).toBe(false)
    expect(isPendingApproval(card({ id: 3, chat_id: 5, ts: NOW / 1000, status: 'rejected' }))).toBe(false)
    expect(isPendingApproval(card({ id: 4, chat_id: 5, ts: NOW / 1000, status: 'expired' }))).toBe(false)
    expect(isPendingApproval(card({ id: 5, chat_id: 5, ts: NOW / 1000, status: 'cancelled' }))).toBe(false)
    expect(isPendingApproval(card({ id: 6, chat_id: 5, ts: NOW / 1000 }))).toBe(false)
  })
})

describe('formatApprovalWait', () => {
  it('按间隔给出等待时长文案', () => {
    expect(formatApprovalWait(NOW / 1000 - 20, NOW)).toBe('刚刚')
    expect(formatApprovalWait((NOW - 5 * 60_000) / 1000, NOW)).toBe('5 分钟')
    expect(formatApprovalWait((NOW - 3 * 3_600_000) / 1000, NOW)).toBe('3 小时')
    expect(formatApprovalWait((NOW - 2 * 86_400_000) / 1000, NOW)).toBe('2 天')
  })

  it('非法时间给空串，未来时间按刚刚处理', () => {
    expect(formatApprovalWait(Number.NaN, NOW)).toBe('')
    expect(formatApprovalWait(0, NOW)).toBe('')
    expect(formatApprovalWait((NOW + 30_000) / 1000, NOW)).toBe('刚刚')
  })
})

describe('approvalTitle', () => {
  it('提问卡用问题摘要，其余按种类给固定文案或工具名', () => {
    expect(approvalTitle(card({ id: 1, chat_id: 5, ts: 1, kind: 'question', question: '  要继续吗？ ' }))).toBe('要继续吗？')
    expect(approvalTitle(card({ id: 2, chat_id: 5, ts: 1, kind: 'question' }))).toBe('shell')
    expect(approvalTitle(card({ id: 3, chat_id: 5, ts: 1, kind: 'help' }))).toBe('请你接手电脑')
    expect(approvalTitle(card({ id: 4, chat_id: 5, ts: 1, doubt: { started: 1, tool: 'shell', args: {}, checked: '' } }))).toBe('有一步说不准做没做成')
    expect(approvalTitle(card({ id: 5, chat_id: 5, ts: 1, tool: 'generate_image' }))).toBe('generate_image')
  })
})

describe('approvalQueue', () => {
  it('只聚合本群相关且待处理的卡，等最久的排前面', () => {
    const approvals: Record<number, Approval> = {
      1: card({ id: 1, chat_id: 5, ts: (NOW - 60_000) / 1000, status: 'pending' }),
      2: card({ id: 2, chat_id: 9, ts: (NOW - 30_000) / 1000, status: 'pending' }),
      3: card({ id: 3, chat_id: 5, ts: (NOW - 10 * 60_000) / 1000, status: 'pending', origin_chat_id: 5 }),
      4: card({ id: 4, chat_id: 9, ts: (NOW - 20_000) / 1000, status: 'pending', origin_chat_id: 5 }),
      5: card({ id: 5, chat_id: 5, ts: NOW / 1000, status: 'approved' }),
    }
    const queue = approvalQueue({ approvals, chatId: 5, now: NOW })
    // 聊天 9 里没镜像的卡不出现；处理过的不出现；等最久的在前
    expect(queue.map((x) => x.id)).toEqual([3, 1, 4])
    expect(queue[0]).toMatchObject({ id: 3, taskId: 7, waitLabel: '10 分钟' })
  })

  it('空聚合与无关群给空队列', () => {
    expect(approvalQueue({ approvals: {}, chatId: 5, now: NOW })).toEqual([])
    expect(approvalQueue({ approvals: { 2: card({ id: 2, chat_id: 9, ts: NOW / 1000, status: 'pending' }) }, chatId: 5, now: NOW })).toEqual([])
  })
})

describe('pendingApprovalCount', () => {
  it('与队列同口径计数', () => {
    const approvals: Record<number, Approval> = {
      1: card({ id: 1, chat_id: 5, ts: NOW / 1000, status: 'pending' }),
      2: card({ id: 2, chat_id: 9, ts: NOW / 1000, status: 'pending' }),
      3: card({ id: 3, chat_id: 5, ts: NOW / 1000, status: 'rejected' }),
    }
    expect(pendingApprovalCount({ approvals, chatId: 5 })).toBe(1)
    expect(pendingApprovalCount({ approvals: {}, chatId: 5 })).toBe(0)
  })
})
