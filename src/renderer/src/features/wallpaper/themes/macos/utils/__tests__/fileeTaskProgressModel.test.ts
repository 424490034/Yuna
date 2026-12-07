// info 壁纸窗口文件转换进度模型测试
// info 覆盖新增、更新、终态移除与首帧合并

import type { FileeTaskSnapshot } from '../../../../../../../../shared/types/fileeTask'
import {
  mergeSeedProgressItems,
  toProgressItem,
  upsertProgressItems,
} from '../fileeTaskProgressModel'

// info 构造任务快照
function makeTask(patch: Partial<FileeTaskSnapshot> = {}): FileeTaskSnapshot {
  return {
    taskId: 'ft_1',
    kind: 'convert',
    status: 'running',
    sources: ['D:/a/one.txt'],
    target: 'pdf',
    results: [],
    createdAt: 1,
    ...patch,
  }
}

describe('fileeTaskProgressModel', () => {
  it('转换任务快照映射为目标格式、文件数与创建时间', () => {
    expect(
      toProgressItem(makeTask({ sources: ['a', 'b'], target: 'png', progress: { completed: 1, total: 2 } })),
    ).toEqual({
      taskId: 'ft_1',
      target: 'png',
      completed: 1,
      total: 2,
      status: 'running',
      createdAt: 1,
    })
  })

  it('无实时进度时按逐文件结果推断完成数', () => {
    const item = toProgressItem(
      makeTask({
        sources: ['a', 'b'],
        results: [{ source: 'a', output: 'a.pdf' }],
      }),
    )
    expect(item.completed).toBe(1)
  })

  it('进行中任务新增与更新去重', () => {
    const added = upsertProgressItems([], makeTask())
    expect(added).toHaveLength(1)

    const updated = upsertProgressItems(added, makeTask({ status: 'running', target: 'jpg' }))
    expect(updated).toHaveLength(1)
    expect(updated[0].target).toBe('jpg')
  })

  it('终态任务从进度列表移除', () => {
    const current = upsertProgressItems([], makeTask())
    expect(upsertProgressItems(current, makeTask({ status: 'done' }))).toHaveLength(0)
    expect(upsertProgressItems(current, makeTask({ status: 'error' }))).toHaveLength(0)
    expect(upsertProgressItems(current, makeTask({ status: 'cancelled' }))).toHaveLength(0)
  })

  it('非转换任务与排队态处理', () => {
    expect(upsertProgressItems([], makeTask({ kind: 'watch' }))).toHaveLength(0)
    expect(upsertProgressItems([], makeTask({ status: 'queued' }))[0].status).toBe('queued')
  })

  it('首帧合并仅补充进行中任务', () => {
    const merged = mergeSeedProgressItems([], [
      makeTask({ taskId: 'a', status: 'running' }),
      makeTask({ taskId: 'b', status: 'done' }),
      makeTask({ taskId: 'c', status: 'queued' }),
    ])

    expect(merged.map((item) => item.taskId)).toEqual(['a', 'c'])
  })
})
