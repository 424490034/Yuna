/**
 * useFileeTasks 轮询启停测试
 * 覆盖：存在活动任务时按 2s 轮询；全部终态后停止轮询；active=false 不轮询
 */

import { act, renderHook } from '@testing-library/react'

jest.mock('../../../../../../../../../agent-chat/src/apis/filee', () => ({
  useFileeTaskList: jest.fn(),
  useFileeTaskCancel: jest.fn(),
}))

import { useFileeTaskList, useFileeTaskCancel } from '../../../../../../../../../agent-chat/src/apis/filee'
import { useFileeTasks } from '../../../../../../../../../agent-chat/src/components/settings/tools/filee/hooks/useFileeTasks'
import type { FileeTask } from '../../../../../../../../../agent-chat/src/components/settings/tools/filee/filee.types'

const mockedListHook = useFileeTaskList as jest.Mock
const mockedCancelHook = useFileeTaskCancel as jest.Mock
const listRequest = jest.fn()
const cancelRequest = jest.fn()

// info 构造任务
function makeTask(status: FileeTask['status']): FileeTask {
  return {
    taskId: 'ft_1',
    kind: 'convert',
    status,
    sources: ['a.png'],
    target: 'webp',
    results: [],
    createdAt: Date.now(),
  }
}

// info 冲刷挂起的 promise
async function flush(): Promise<void> {
  await act(async () => {
    await Promise.resolve()
    await Promise.resolve()
  })
}

beforeEach(() => {
  jest.useFakeTimers()
  listRequest.mockReset()
  cancelRequest.mockReset()
  mockedListHook.mockReturnValue([null, listRequest])
  mockedCancelHook.mockReturnValue([null, cancelRequest])
})

afterEach(() => {
  jest.useRealTimers()
})

describe('useFileeTasks 轮询', () => {
  it('活动任务存在时每 2s 轮询，终态后停止', async () => {
    let tasks: FileeTask[] = [makeTask('running')]
    listRequest.mockImplementation(async () => ({ data: { tasks } }))

    renderHook(() => useFileeTasks(true))
    await flush()
    expect(listRequest).toHaveBeenCalledTimes(1)

    // info 推进 2s 触发一次轮询
    await act(async () => {
      jest.advanceTimersByTime(2000)
    })
    await flush()
    expect(listRequest.mock.calls.length).toBeGreaterThanOrEqual(2)

    // info 任务转为终态后，再推进时间不应继续轮询
    tasks = [makeTask('done')]
    await act(async () => {
      jest.advanceTimersByTime(2000)
    })
    await flush()
    const callsAfterDone = listRequest.mock.calls.length
    await act(async () => {
      jest.advanceTimersByTime(6000)
    })
    await flush()
    expect(listRequest.mock.calls.length).toBe(callsAfterDone)
  })

  it('active=false 时不轮询', async () => {
    listRequest.mockImplementation(async () => ({ data: { tasks: [makeTask('running')] } }))
    renderHook(() => useFileeTasks(false))
    await flush()
    const afterMount = listRequest.mock.calls.length
    await act(async () => {
      jest.advanceTimersByTime(6000)
    })
    await flush()
    expect(listRequest.mock.calls.length).toBe(afterMount)
  })
})
