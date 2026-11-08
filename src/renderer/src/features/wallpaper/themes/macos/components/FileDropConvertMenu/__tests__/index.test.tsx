/**
 * 桌面拖入格式网格弹窗测试
 * 覆盖：未装提示、加载态、格式渲染与选择、全量回退提示、打开动作、关闭态
 */

import { fireEvent, render, screen } from '@testing-library/react'
import '@testing-library/jest-dom'
import { FileDropConvertMenu } from '../index'
import type { FileDropMenuState } from '../../../hooks/useFileDropConvert'

// info 构造菜单状态
function makeMenu(overrides: Partial<FileDropMenuState> = {}): FileDropMenuState {
  return {
    open: true,
    x: 10,
    y: 10,
    entries: [{ file: new File(['x'], 'a.png'), path: 'D:/a.png', name: 'a.png' }],
    formats: [],
    fallbackAll: false,
    loading: false,
    cliReady: true,
    converting: null,
    ...overrides,
  }
}

// info 构造格式条目
function makeFormat(id: string, category: string) {
  return { id, name: id.toUpperCase(), category, extensions: [id], writable: true }
}

describe('FileDropConvertMenu', () => {
  it('关闭态不渲染', () => {
    render(
      <FileDropConvertMenu
        menu={makeMenu({ open: false })}
        onSelectFormat={jest.fn()}
        onOpen={jest.fn()}
        onClose={jest.fn()}
      />,
    )
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('CLI 未就绪时只显示提示', () => {
    render(
      <FileDropConvertMenu
        menu={makeMenu({ cliReady: false })}
        onSelectFormat={jest.fn()}
        onOpen={jest.fn()}
        onClose={jest.fn()}
      />,
    )
    expect(screen.getByText(/安装转换内核/)).toBeInTheDocument()
    expect(screen.queryByText('JPG')).not.toBeInTheDocument()
  })

  it('加载中显示加载提示', () => {
    render(
      <FileDropConvertMenu
        menu={makeMenu({ loading: true })}
        onSelectFormat={jest.fn()}
        onOpen={jest.fn()}
        onClose={jest.fn()}
      />,
    )
    expect(screen.getByText('加载转换格式…')).toBeInTheDocument()
  })

  it('渲染分类与格式并回调选择', () => {
    const onSelectFormat = jest.fn()
    render(
      <FileDropConvertMenu
        menu={makeMenu({ formats: [makeFormat('jpg', 'image'), makeFormat('png', 'image')] })}
        onSelectFormat={onSelectFormat}
        onOpen={jest.fn()}
        onClose={jest.fn()}
      />,
    )
    expect(screen.getByText('Image')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'JPG' }))
    expect(onSelectFormat).toHaveBeenCalledWith('jpg')
  })

  it('全量回退时显示提示', () => {
    render(
      <FileDropConvertMenu
        menu={makeMenu({ formats: [makeFormat('jpg', 'image')], fallbackAll: true })}
        onSelectFormat={jest.fn()}
        onOpen={jest.fn()}
        onClose={jest.fn()}
      />,
    )
    expect(screen.getByText('已显示全部可转换格式')).toBeInTheDocument()
  })

  it('点击打开回调 onOpen', () => {
    const onOpen = jest.fn()
    render(
      <FileDropConvertMenu
        menu={makeMenu()}
        onSelectFormat={jest.fn()}
        onOpen={onOpen}
        onClose={jest.fn()}
      />,
    )
    fireEvent.click(screen.getByRole('button', { name: '打开' }))
    expect(onOpen).toHaveBeenCalled()
  })
})
