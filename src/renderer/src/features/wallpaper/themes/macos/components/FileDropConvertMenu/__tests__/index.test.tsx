/**
 * 桌面拖入转换圆盘测试
 * 覆盖：未装提示、加载态、分类与格式渲染、分类切换、全量回退、打开、关闭、转换中禁用
 */

import { fireEvent, render, screen } from '@testing-library/react'
import '@testing-library/jest-dom'
import { FileDropConvertMenu } from '../index'
import type { FileDropMenuState } from '../../../hooks/useFileDropConvert'

// info 构造菜单状态
function makeMenu(overrides: Partial<FileDropMenuState> = {}): FileDropMenuState {
  return {
    open: true,
    x: 960,
    y: 540,
    entries: [{ file: new File(['x'], 'a.png'), path: 'D:/a.png', name: 'a.png' }],
    formats: [],
    fallbackAll: false,
    engineRequired: [],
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

  it('CLI 未就绪时显示安装提示', () => {
    render(
      <FileDropConvertMenu
        menu={makeMenu({ cliReady: false })}
        onSelectFormat={jest.fn()}
        onOpen={jest.fn()}
        onClose={jest.fn()}
      />,
    )
    expect(screen.getByText(/未安装转换内核/)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'PNG' })).not.toBeInTheDocument()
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
    expect(screen.getByRole('button', { name: /图片/ })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'PNG' }))
    expect(onSelectFormat).toHaveBeenCalledWith('png')
  })

  it('悬停其他分类时切换子环格式', () => {
    const onSelectFormat = jest.fn()
    render(
      <FileDropConvertMenu
        menu={makeMenu({ formats: [makeFormat('jpg', 'image'), makeFormat('pdf', 'pdf')] })}
        onSelectFormat={onSelectFormat}
        onOpen={jest.fn()}
        onClose={jest.fn()}
      />,
    )
    fireEvent.mouseEnter(screen.getByRole('button', { name: /PDF/ }))
    fireEvent.click(screen.getByRole('button', { name: 'PDF' }))
    expect(onSelectFormat).toHaveBeenCalledWith('pdf')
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
    expect(screen.getByText('已显示全部格式')).toBeInTheDocument()
  })

  it('点击中心圆回调 onOpen', () => {
    const onOpen = jest.fn()
    render(
      <FileDropConvertMenu
        menu={makeMenu()}
        onSelectFormat={jest.fn()}
        onOpen={onOpen}
        onClose={jest.fn()}
      />,
    )
    fireEvent.click(screen.getByRole('button', { name: '打开原文件' }))
    expect(onOpen).toHaveBeenCalled()
  })

  it('Esc 关闭回调 onClose', () => {
    const onClose = jest.fn()
    render(
      <FileDropConvertMenu
        menu={makeMenu()}
        onSelectFormat={jest.fn()}
        onOpen={jest.fn()}
        onClose={onClose}
      />,
    )
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(onClose).toHaveBeenCalled()
  })

  it('点击圆盘外部关闭，点击圆盘内部不关闭', () => {
    const onClose = jest.fn()
    render(
      <FileDropConvertMenu
        menu={makeMenu()}
        onSelectFormat={jest.fn()}
        onOpen={jest.fn()}
        onClose={onClose}
      />,
    )
    fireEvent.mouseDown(document.body)
    expect(onClose).toHaveBeenCalledTimes(1)
    fireEvent.mouseDown(screen.getByRole('dialog'))
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('转换中禁用格式切片', () => {
    render(
      <FileDropConvertMenu
        menu={makeMenu({
          formats: [makeFormat('jpg', 'image'), makeFormat('png', 'image')],
          converting: 'jpg',
        })}
        onSelectFormat={jest.fn()}
        onOpen={jest.fn()}
        onClose={jest.fn()}
      />,
    )
    expect(screen.getByRole('button', { name: 'JPG' })).toHaveAttribute('aria-disabled', 'true')
    expect(screen.getByRole('button', { name: 'PNG' })).toHaveAttribute('aria-disabled', 'true')
    expect(screen.getByText(/提交中/)).toBeInTheDocument()
  })

  it('转换中中心圆禁用且不触发打开', () => {
    const onOpen = jest.fn()
    render(
      <FileDropConvertMenu
        menu={makeMenu({
          formats: [makeFormat('jpg', 'image')],
          converting: 'jpg',
        })}
        onSelectFormat={jest.fn()}
        onOpen={onOpen}
        onClose={jest.fn()}
      />,
    )
    const hub = screen.getByRole('button', { name: '打开原文件' })
    expect(hub).toBeDisabled()
    fireEvent.click(hub)
    expect(onOpen).not.toHaveBeenCalled()
  })

  it('空态显示暂无可用的转换格式', () => {
    render(
      <FileDropConvertMenu
        menu={makeMenu({ formats: [] })}
        onSelectFormat={jest.fn()}
        onOpen={jest.fn()}
        onClose={jest.fn()}
      />,
    )
    expect(screen.getByText('暂无可用的转换格式')).toBeInTheDocument()
  })

  it('键盘 Enter 选择格式', () => {
    const onSelectFormat = jest.fn()
    render(
      <FileDropConvertMenu
        menu={makeMenu({ formats: [makeFormat('png', 'image')] })}
        onSelectFormat={onSelectFormat}
        onOpen={jest.fn()}
        onClose={jest.fn()}
      />,
    )
    fireEvent.keyDown(screen.getByRole('button', { name: 'PNG' }), { key: 'Enter' })
    expect(onSelectFormat).toHaveBeenCalledWith('png')
  })

  it('点击分类不触发格式选择', () => {
    const onSelectFormat = jest.fn()
    render(
      <FileDropConvertMenu
        menu={makeMenu({ formats: [makeFormat('png', 'image')] })}
        onSelectFormat={onSelectFormat}
        onOpen={jest.fn()}
        onClose={jest.fn()}
      />,
    )
    fireEvent.click(screen.getByRole('button', { name: /图片/ }))
    expect(onSelectFormat).not.toHaveBeenCalled()
  })

  it('需要安装引擎的格式置灰并展示 title 提示', () => {
    const onSelectFormat = jest.fn()
    render(
      <FileDropConvertMenu
        menu={makeMenu({
          formats: [makeFormat('png', 'image'), makeFormat('webp', 'image')],
          engineRequired: ['webp'],
        })}
        onSelectFormat={onSelectFormat}
        onOpen={jest.fn()}
        onClose={jest.fn()}
      />,
    )
    const blocked = screen.getByRole('button', { name: 'WEBP' })
    expect(blocked).toHaveAttribute('aria-disabled', 'true')
    expect(blocked.querySelector('path')).toHaveAttribute('opacity', '0.45')
    expect(blocked.querySelector('title')).toHaveTextContent('需要安装对应的转换引擎后可用')
    fireEvent.click(blocked)
    expect(onSelectFormat).not.toHaveBeenCalled()
    expect(screen.getByRole('button', { name: 'PNG' })).not.toHaveAttribute('aria-disabled')
  })

  it('全部格式都需要引擎时提示安装转换引擎', () => {
    render(
      <FileDropConvertMenu
        menu={makeMenu({
          formats: [makeFormat('mp4', 'video')],
          engineRequired: ['mp4'],
        })}
        onSelectFormat={jest.fn()}
        onOpen={jest.fn()}
        onClose={jest.fn()}
      />,
    )
    expect(screen.getByText('需安装转换引擎')).toBeInTheDocument()
  })

  it('默认展开首个有可用格式的分类', () => {
    render(
      <FileDropConvertMenu
        menu={makeMenu({
          formats: [makeFormat('doc', 'document'), makeFormat('epub', 'ebook')],
          engineRequired: ['doc'],
        })}
        onSelectFormat={jest.fn()}
        onOpen={jest.fn()}
        onClose={jest.fn()}
      />,
    )
    expect(screen.getByRole('button', { name: 'EPUB' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'DOC' })).not.toBeInTheDocument()
    fireEvent.mouseEnter(screen.getByRole('button', { name: /文档/ }))
    expect(screen.getByRole('button', { name: 'DOC' })).toHaveAttribute('aria-disabled', 'true')
  })
})
