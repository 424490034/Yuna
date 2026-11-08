// info 圆盘菜单状态与交互
// info 负责定位钳制、分类展开、切片构建、标题文案与关闭逻辑

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { RefObject } from 'react'
import type { FileDropMenuState } from '../../../hooks/useFileDropConvert'
import { groupFormats } from '../../../utils/fileDropConvertModel'
import {
  DONUT_CLAMP_RADIUS,
  categoryCaption,
  categoryDisplayLabel,
  clampDonutCenter,
} from '../../../utils/donutGeometry'
import type { DonutRingItem } from '../DonutRing'

// info 占位环切片
export const DONUT_PLACEHOLDER_ITEMS: DonutRingItem[] = Array.from(
  { length: 8 },
  (_, index) => ({ key: `placeholder:${index}`, label: '', disabled: true }),
)

// info 需要安装可选引擎的提示文案
export const ENGINE_REQUIRED_HINT = '需要安装对应的转换引擎后可用'

// info 圆盘菜单 Hook 入参
export interface UseDonutMenuStateProps {
  /** 菜单状态 */
  menu: FileDropMenuState
  /** 选择格式 */
  onSelectFormat: (formatId: string) => void
  /** 关闭 */
  onClose: () => void
}

// info 圆盘菜单视图状态
export interface DonutMenuViewState {
  /** 定位层引用 */
  layerRef: RefObject<HTMLDivElement | null>
  /** 圆心坐标 */
  center: { x: number; y: number }
  /** 是否已有分类 */
  hasGroups: boolean
  /** 是否已展开分类 */
  hasExpandedGroup: boolean
  /** 主环切片 */
  mainItems: DonutRingItem[]
  /** 子环切片 */
  subItems: DonutRingItem[]
  /** 子环父级角度 */
  parentSpan: number
  /** 子环中心角 */
  parentMid: number
  /** 当前悬停 key */
  hoveredKey: string | null
  /** 中心圆标题 */
  title: string
  /** 中心圆副标题 */
  subtitle: string
  /** 主环悬停 */
  handleMainHover: (key: string | null) => void
  /** 主环点击 */
  handleMainSelect: (key: string) => void
  /** 子环悬停 */
  handleSubHover: (key: string | null) => void
  /** 子环点击 */
  handleSubSelect: (key: string) => void
}

// info 圆盘菜单状态
export function useDonutMenuState(props: UseDonutMenuStateProps): DonutMenuViewState {
  const { menu, onSelectFormat, onClose } = props
  const layerRef = useRef<HTMLDivElement | null>(null)
  const [center, setCenter] = useState({ x: 0, y: 0 })
  const [expandedCategory, setExpandedCategory] = useState<string | null>(null)
  const [hoveredKey, setHoveredKey] = useState<string | null>(null)

  const groups = useMemo(() => groupFormats(menu.formats), [menu.formats])
  const expandedGroup = useMemo(
    () => groups.find((group) => group.category === expandedCategory) ?? null,
    [expandedCategory, groups],
  )

  // info 打开或落点变化时钳制圆心，窗口尺寸变化时重算
  useLayoutEffect(() => {
    if (!menu.open) return
    const update = (): void => {
      setCenter(
        clampDonutCenter({
          x: menu.x,
          y: menu.y,
          radius: DONUT_CLAMP_RADIUS,
          viewportWidth: window.innerWidth,
          viewportHeight: window.innerHeight,
        }),
      )
    }
    update()
    window.addEventListener('resize', update)
    return () => window.removeEventListener('resize', update)
  }, [menu.open, menu.x, menu.y])

  // info 点击圆盘外部关闭
  useEffect(() => {
    if (!menu.open) return
    const handlePointerDown = (event: MouseEvent): void => {
      const node = layerRef.current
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

  // info 打开时默认展开首个有可用格式的分类
  useEffect(() => {
    if (!menu.open) {
      setExpandedCategory(null)
      setHoveredKey(null)
      return
    }
    if (groups.length === 0) return
    setExpandedCategory((prev) => {
      if (prev && groups.some((group) => group.category === prev)) return prev
      const preferred = groups.find((group) =>
        group.items.some((item) => !menu.engineRequired.includes(item.id)),
      )
      return (preferred ?? groups[0]).category
    })
  }, [groups, menu.engineRequired, menu.open])

  // info 主环悬停：切换展开分类
  const handleMainHover = useCallback((key: string | null): void => {
    setHoveredKey(key)
    if (key?.startsWith('cat:')) {
      setExpandedCategory(key.slice(4))
    }
  }, [])

  // info 主环点击：展开分类
  const handleMainSelect = useCallback((key: string): void => {
    if (key.startsWith('cat:')) {
      setExpandedCategory(key.slice(4))
    }
  }, [])

  // info 子环悬停
  const handleSubHover = useCallback((key: string | null): void => {
    setHoveredKey(key)
  }, [])

  // info 子环点击：提交转换
  const handleSubSelect = useCallback(
    (key: string): void => {
      if (key.startsWith('fmt:')) {
        onSelectFormat(key.slice(4))
      }
    },
    [onSelectFormat],
  )

  // info 主环切片（分类）
  const mainItems = useMemo<DonutRingItem[]>(
    () =>
      groups.map((group) => ({
        key: `cat:${group.category}`,
        label: categoryDisplayLabel(group.category),
        caption: categoryCaption(group.items.length),
      })),
    [groups],
  )

  // info 子环切片（格式）
  const subItems = useMemo<DonutRingItem[]>(
    () =>
      expandedGroup
        ? expandedGroup.items.map((item) => ({
            key: `fmt:${item.id}`,
            label: item.name || item.id.toUpperCase(),
            disabled: menu.converting !== null || menu.engineRequired.includes(item.id),
            title: menu.engineRequired.includes(item.id) ? ENGINE_REQUIRED_HINT : undefined,
          }))
        : [],
    [expandedGroup, menu.converting, menu.engineRequired],
  )

  const expandedIndex = expandedGroup
    ? groups.findIndex((group) => group.category === expandedGroup.category)
    : -1
  const parentSpan = groups.length > 0 ? (Math.PI * 2) / groups.length : 0
  const parentMid = expandedIndex >= 0 ? expandedIndex * parentSpan : 0

  // info 中心圆标题
  const title = useMemo(
    () => (menu.entries.length === 1 ? menu.entries[0].name : `${menu.entries.length} 个文件`),
    [menu.entries],
  )

  // info 中心圆副标题
  const subtitle = useMemo(() => {
    if (menu.converting) return `提交中… ${menu.converting.toUpperCase()}`
    if (menu.loading) return '加载转换格式…'
    if (!menu.cliReady) return '未安装转换内核'
    if (groups.length === 0) return '暂无可用的转换格式'
    if (menu.fallbackAll) return '已显示全部格式'
    const hasUsableFormat = groups.some((group) =>
      group.items.some((item) => !menu.engineRequired.includes(item.id)),
    )
    if (!hasUsableFormat) return '需安装转换引擎'
    return menu.entries.length === 1 ? '1 个文件' : '选择转换格式'
  }, [
    groups,
    menu.cliReady,
    menu.converting,
    menu.engineRequired,
    menu.entries.length,
    menu.fallbackAll,
    menu.loading,
  ])

  return {
    layerRef,
    center,
    hasGroups: groups.length > 0,
    hasExpandedGroup: expandedGroup !== null,
    mainItems,
    subItems,
    parentSpan,
    parentMid,
    hoveredKey,
    title,
    subtitle,
    handleMainHover,
    handleMainSelect,
    handleSubHover,
    handleSubSelect,
  }
}
