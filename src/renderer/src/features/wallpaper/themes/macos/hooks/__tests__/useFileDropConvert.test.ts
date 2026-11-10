/**
 * 桌面拖入转换 Hook 测试
 * 覆盖：关闭并重新拖入后，旧转换请求不得关闭新菜单
 */

import { act, renderHook, waitFor } from '@testing-library/react'
import { useFileDropConvert } from '../useFileDropConvert'

jest.mock('antd', () => ({
  message: {
    success: jest.fn(),
    error: jest.fn(),
    info: jest.fn(),
    warning: jest.fn(),
  },
}))

jest.mock('../../../../../../apis/filee', () => {
  const convert = jest.fn()
  return {
    useFileeCliStatus: () => [
      null,
      jest.fn().mockResolvedValue({ data: { status: 'ready' } }),
    ],
    useFileeFormats: () => [
      null,
      jest.fn().mockResolvedValue({
        data: {
          formats: [
            {
              id: 'png',
              name: 'PNG',
              category: 'image',
              extensions: ['png'],
              writable: true,
            },
            {
              id: 'jpg',
              name: 'JPG',
              category: 'image',
              extensions: ['jpg'],
              writable: true,
            },
          ],
          targets: ['png'],
          withEngines: ['jpg'],
        },
      }),
    ],
    useFileeConvert: () => [null, convert],
    __mockConvert: convert,
  }
})

// info 拖入条目
const entries = [{ file: new File(['x'], 'a.png'), path: 'D:/a.png', name: 'a.png' }]

describe('useFileDropConvert', () => {
  it('关闭并重新拖入后，旧转换请求不会关闭新菜单', async () => {
    const { __mockConvert } = jest.requireMock('../../../../../../apis/filee') as {
      __mockConvert: jest.Mock
    }
    let resolveConvert: (value: unknown) => void = () => undefined
    __mockConvert.mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveConvert = resolve
        }),
    )

    const { result } = renderHook(() => useFileDropConvert(jest.fn()))

    await act(async () => {
      result.current.openForDrop(entries, { x: 100, y: 100 })
    })
    await waitFor(() => expect(result.current.menu.loading).toBe(false))
    expect(result.current.menu.open).toBe(true)
    expect(result.current.menu.engineRequired).toEqual(['jpg'])

    act(() => {
      void result.current.selectFormat('png')
    })
    expect(result.current.menu.converting).toBe('png')

    act(() => {
      result.current.close()
    })
    expect(result.current.menu.open).toBe(false)

    await act(async () => {
      result.current.openForDrop(entries, { x: 200, y: 200 })
    })
    await waitFor(() => expect(result.current.menu.loading).toBe(false))
    expect(result.current.menu.open).toBe(true)

    await act(async () => {
      resolveConvert({ data: { taskId: '1', status: 'queued' } })
    })

    expect(result.current.menu.open).toBe(true)
    expect(result.current.menu.converting).toBeNull()
  })

  it('需要安装引擎的格式不提交转换', async () => {
    const { __mockConvert } = jest.requireMock('../../../../../../apis/filee') as {
      __mockConvert: jest.Mock
    }
    __mockConvert.mockClear()

    const { result } = renderHook(() => useFileDropConvert(jest.fn()))

    await act(async () => {
      result.current.openForDrop(entries, { x: 100, y: 100 })
    })
    await waitFor(() => expect(result.current.menu.loading).toBe(false))

    await act(async () => {
      await result.current.selectFormat('jpg')
    })

    expect(__mockConvert).not.toHaveBeenCalled()
    expect(result.current.menu.converting).toBeNull()
  })
})
