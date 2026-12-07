// info Filee 任务通知核心纯函数测试
// info 覆盖成功/失败文案、失败原因优先级、点击定位路径与忽略态

import type { FileeTaskSnapshot } from '../../../../shared/types/fileeTask'
import { buildFileeTaskNotification } from '../fileeTaskNotifierCore'

// info 构造任务快照
function makeTask(patch: Partial<FileeTaskSnapshot> = {}): FileeTaskSnapshot {
  return {
    taskId: 'ft_1',
    kind: 'convert',
    status: 'done',
    sources: ['D:/a/one.txt', 'D:/a/two.txt'],
    target: 'pdf',
    results: [],
    createdAt: 1,
    ...patch,
  }
}

describe('buildFileeTaskNotification', () => {
  it('成功任务返回成功文案并定位首个产物', () => {
    const task = makeTask({
      results: [
        { source: 'D:/a/one.txt', output: 'D:/a/one.pdf' },
        { source: 'D:/a/two.txt', output: 'D:/a/two.pdf' },
      ],
    })

    const result = buildFileeTaskNotification(task)

    expect(result).not.toBeNull()
    expect(result?.title).toBe('文件转换完成')
    expect(result?.body).toContain('2/2')
    expect(result?.body).toContain('PDF')
    expect(result?.revealPath).toBe('D:/a/one.pdf')
  })

  it('成功任务无产物时定位首个源文件', () => {
    const result = buildFileeTaskNotification(makeTask())

    expect(result?.revealPath).toBe('D:/a/one.txt')
  })

  it('失败任务优先展示逐文件失败原因并定位失败源文件', () => {
    const task = makeTask({
      status: 'error',
      error: 'filee-cli exit 1',
      results: [
        { source: 'D:/a/one.txt', output: 'D:/a/one.pdf' },
        { source: 'D:/a/two.txt', error: 'unsupported engine' },
      ],
    })

    const result = buildFileeTaskNotification(task)

    expect(result?.title).toBe('文件转换失败')
    expect(result?.body).toContain('unsupported engine')
    expect(result?.body).toContain('1/2')
    expect(result?.revealPath).toBe('D:/a/two.txt')
  })

  it('失败任务无逐文件原因时回退任务错误信息', () => {
    const result = buildFileeTaskNotification(makeTask({ status: 'error', error: 'boom' }))

    expect(result?.body).toContain('boom')
  })

  it('过长失败原因截断', () => {
    const reason = 'x'.repeat(300)
    const result = buildFileeTaskNotification(
      makeTask({ status: 'error', sources: ['D:/a/x.txt'], results: [{ source: 'D:/a/x.txt', error: reason }] }),
    )

    expect((result?.body ?? '').length).toBeLessThanOrEqual(120)
  })

  it('非终态、已取消与非转换任务不产生通知', () => {
    expect(buildFileeTaskNotification(makeTask({ status: 'queued' }))).toBeNull()
    expect(buildFileeTaskNotification(makeTask({ status: 'running' }))).toBeNull()
    expect(buildFileeTaskNotification(makeTask({ status: 'cancelled' }))).toBeNull()
    expect(buildFileeTaskNotification(makeTask({ kind: 'watch' }))).toBeNull()
  })
})
