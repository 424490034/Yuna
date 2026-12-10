/**
 * officeWatch 稳定判定单测
 * 覆盖：新建等待稳定、变化重置计时、已处理跳过、消失文件清理
 */

jest.mock('../../logger', () => ({
  aiLogger: { info: jest.fn(), warn: jest.fn(), error: jest.fn() },
}))
jest.mock('../CliManager', () => ({ resolveFileeCliPath: jest.fn(() => '/fake/cli') }))
jest.mock('../officePdfService', () => ({
  resolveSofficePath: jest.fn(() => null),
  runSofficePdfBatch: jest.fn(),
}))

import { collectSettleReady, type SettleEntry } from '../officeWatch'

describe('collectSettleReady', () => {
  it('首次出现仅登记计时，未到稳定时长不转', () => {
    const { ready, pending } = collectSettleReady({
      now: 1000,
      settleMs: 2000,
      files: [{ path: '/a.docx', size: 10, mtimeMs: 100 }],
      pending: new Map(),
      processed: new Set(),
    })
    expect(ready).toEqual([])
    expect(pending.get('/a.docx')).toEqual({ size: 10, mtimeMs: 100, since: 1000 })
  })

  it('稳定超过阈值后转为可转换', () => {
    const pending = new Map<string, SettleEntry>([['/a.docx', { size: 10, mtimeMs: 100, since: 1000 }]])
    const { ready } = collectSettleReady({
      now: 3500,
      settleMs: 2000,
      files: [{ path: '/a.docx', size: 10, mtimeMs: 100 }],
      pending,
      processed: new Set(),
    })
    expect(ready).toEqual(['/a.docx'])
  })

  it('文件变化时重置计时', () => {
    const pending = new Map<string, SettleEntry>([['/a.docx', { size: 10, mtimeMs: 100, since: 1000 }]])
    const { ready, pending: next } = collectSettleReady({
      now: 3500,
      settleMs: 2000,
      files: [{ path: '/a.docx', size: 20, mtimeMs: 200 }],
      pending,
      processed: new Set(),
    })
    expect(ready).toEqual([])
    expect(next.get('/a.docx')).toEqual({ size: 20, mtimeMs: 200, since: 3500 })
  })

  it('已处理文件被跳过', () => {
    const pending = new Map<string, SettleEntry>([['/a.docx', { size: 10, mtimeMs: 100, since: 0 }]])
    const { ready } = collectSettleReady({
      now: 5000,
      settleMs: 2000,
      files: [{ path: '/a.docx', size: 10, mtimeMs: 100 }],
      pending,
      processed: new Set(['/a.docx']),
    })
    expect(ready).toEqual([])
  })

  it('消失文件的跟踪项被清理', () => {
    const pending = new Map<string, SettleEntry>([['/gone.docx', { size: 1, mtimeMs: 1, since: 0 }]])
    const { pending: next } = collectSettleReady({
      now: 5000,
      settleMs: 2000,
      files: [],
      pending,
      processed: new Set(),
    })
    expect(next.size).toBe(0)
  })
})
