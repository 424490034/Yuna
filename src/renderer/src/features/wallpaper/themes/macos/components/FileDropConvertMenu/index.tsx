// info 桌面拖入格式网格弹窗
// info 跟随光标定位，按分类展示可转换格式，头部提供「打开」动作

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import styled from 'styled-components'
import { Button } from 'antd'
import { Color, DarkColor } from '../../../../../../styles/Color'
import {
  MENU_HEIGHT,
  MENU_WIDTH,
  categoryLabel,
  clampMenuPosition,
  groupFormats,
} from '../../utils/fileDropConvertModel'
import type { FileDropMenuState } from '../../hooks/useFileDropConvert'

// info 弹窗属性
interface FileDropConvertMenuProps {
  /** 菜单状态 */
  menu: FileDropMenuState
  /** 选择格式 */
  onSelectFormat: (formatId: string) => void
  /** 打开原文件 */
  onOpen: () => void
  /** 关闭 */
  onClose: () => void
}

// info 桌面拖入格式网格弹窗
export function FileDropConvertMenu(props: FileDropConvertMenuProps) {
  const { menu, onSelectFormat, onOpen, onClose } = props
  const panelRef = useRef<HTMLDivElement | null>(null)
  const [position, setPosition] = useState({ left: menu.x, top: menu.y })

  // info 打开或条目变化时按视口钳制位置
  useLayoutEffect(() => {
    if (!menu.open) return
    const width = panelRef.current?.offsetWidth ?? MENU_WIDTH
    const height = panelRef.current?.offsetHeight ?? MENU_HEIGHT
    setPosition(
      clampMenuPosition({
        x: menu.x,
        y: menu.y,
        width,
        height,
        viewportWidth: window.innerWidth,
        viewportHeight: window.innerHeight,
      }),
    )
  }, [menu.open, menu.x, menu.y, menu.formats.length, menu.loading])

  // info 点击外部关闭
  useEffect(() => {
    if (!menu.open) return
    const handlePointerDown = (event: MouseEvent): void => {
      const node = panelRef.current
      if (node && event.target instanceof Node && !node.contains(event.target)) {
        onClose()
      }
    }
    document.addEventListener('mousedown', handlePointerDown, true)
    return () => document.removeEventListener('mousedown', handlePointerDown, true)
  }, [menu.open, onClose])

  // info Esc 关闭
  useEffect(() => {
    if (!menu.open) return
    const handleKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') onClose()
    }
    document.addEventListener('keydown', handleKeyDown)
    return () => document.removeEventListener('keydown', handleKeyDown)
  }, [menu.open, onClose])

  // info 选择格式
  const handleSelect = useCallback(
    (formatId: string) => {
      onSelectFormat(formatId)
    },
    [onSelectFormat],
  )

  if (!menu.open) return null

  const groups = groupFormats(menu.formats)

  return createPortal(
    <Panel ref={panelRef} style={{ left: position.left, top: position.top }} role="dialog" aria-label="文件转换">
      <Header>
        <HeaderText>转换 {menu.entries.length} 个文件</HeaderText>
        <Button type="text" size="small" onClick={onOpen}>
          打开
        </Button>
      </Header>

      {!menu.cliReady ? (
        <Hint>请先在 IDE 设置 → 工具 → 转换内核 中安装转换内核</Hint>
      ) : menu.loading ? (
        <Hint>加载转换格式…</Hint>
      ) : groups.length === 0 ? (
        <Hint>暂无可用的转换格式</Hint>
      ) : (
        <Body>
          {menu.fallbackAll ? <Hint>已显示全部可转换格式</Hint> : null}
          {groups.map((group) => (
            <Group key={group.category}>
              <GroupTitle>{categoryLabel(group.category)}</GroupTitle>
              <Grid>
                {group.items.map((item) => (
                  <FormatButton
                    key={item.id}
                    type="text"
                    size="small"
                    loading={menu.converting === item.id}
                    disabled={menu.converting !== null && menu.converting !== item.id}
                    onClick={() => handleSelect(item.id)}
                  >
                    {item.name || item.id.toUpperCase()}
                  </FormatButton>
                ))}
              </Grid>
            </Group>
          ))}
        </Body>
      )}
    </Panel>,
    document.body,
  )
}

// info 面板容器（玻璃拟态，暗色主题覆盖）
const Panel = styled.div`
  position: fixed;
  z-index: 9999;
  width: ${MENU_WIDTH}px;
  max-height: 70vh;
  display: flex;
  flex-direction: column;
  padding: 10px 12px 12px;
  border-radius: 12px;
  border: 1px solid ${Color.GlassBorder};
  background: ${Color.GlassBackground};
  backdrop-filter: blur(18px);
  box-shadow: 0 12px 36px rgba(0, 0, 0, 0.22);
  color: ${Color.TextPrimary};

  html[data-theme='dark'] & {
    border-color: ${DarkColor.GlassBorder};
    background: ${DarkColor.GlassBackground};
    color: ${DarkColor.TextPrimary};
  }
`

// info 头部
const Header = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding-bottom: 6px;
`

// info 头部文案
const HeaderText = styled.span`
  font-size: 12px;
  font-weight: 600;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
`

// info 内容区（可滚动）
const Body = styled.div`
  display: flex;
  flex-direction: column;
  gap: 8px;
  overflow-y: auto;
`

// info 分类分组
const Group = styled.div`
  display: flex;
  flex-direction: column;
  gap: 4px;
`

// info 分类标题
const GroupTitle = styled.span`
  font-size: 11px;
  color: ${Color.TextDesc};

  html[data-theme='dark'] & {
    color: ${DarkColor.TextDesc};
  }
`

// info 格式网格
const Grid = styled.div`
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 4px;
`

// info 格式按钮
const FormatButton = styled(Button)`
  justify-content: center;
  padding: 2px 4px;
  font-size: 12px;
  color: ${Color.TextPrimary};

  html[data-theme='dark'] & {
    color: ${DarkColor.TextPrimary};
  }
`

// info 提示文案
const Hint = styled.p`
  margin: 4px 0;
  font-size: 12px;
  line-height: 1.45;
  color: ${Color.TextDesc};

  html[data-theme='dark'] & {
    color: ${DarkColor.TextDesc};
  }
`
