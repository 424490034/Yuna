/**
 * 菜单栏溢出折叠（WacOS menubar.rs:1839,1817）：
 * 逐项测量自然宽度并缓存，按稳定的可用宽度（右侧区域左缘）决定可见项数量，
 * 放不下的项折叠进 `»` 弹出面板。宽度缓存保证「隐藏项不改变可用宽度」，
 * 避免「隐藏→变宽→再隐藏」的自激振荡。
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import styled from 'styled-components';
import { More } from '@icon-park/react';
import { IconPack } from '../../../../../../components/Icon';
import { Popover } from '../../../../../../components/Popover';
import { MenuBarHighlight } from './MenuBarLayout';
import {
  MenuBarPosition,
  isMenuBarHorizontalPosition,
  isMenuBarVerticalPosition,
} from '../../consts/menuBar';

type MenuBarOverflowProps = {
  menuBarPosition: MenuBarPosition;
  popupPlacement: 'bottom' | 'top' | 'left' | 'right';
  /** 逐项渲染（保持原交互），折叠后由本组件在弹层内渲染 */
  children: React.ReactNode;
};

/** 横向子项间距（与 Container 横向 gap 一致） */
const ITEM_GAP = 2;
/** 溢出触发器保留的最小右缘空隙（menubar.rs:1839 r−8 同口径收紧） */
const EDGE_RESERVE = 8;
/** 溢出按钮自身宽度预算（图标 14 + 左右 padding 8×2） */
const OVERFLOW_BTN_WIDTH = 34;

export const MenuBarOverflow: React.FC<MenuBarOverflowProps> = ({
  menuBarPosition,
  popupPlacement,
  children,
}) => {
  /** 折叠容器（可用宽度基准的起点） */
  const containerRef = useRef<HTMLDivElement | null>(null);
  /** 可见项元素引用（仅用于首次测量自然宽度） */
  const itemRefsRef = useRef<Map<string, HTMLElement>>(new Map());
  /** 子项自然宽度缓存（隐藏后仍可复算，避免反馈回路） */
  const itemWidthsRef = useRef<number[]>([]);

  /** 子项数组（保持声明顺序，供测量与折叠切片复用） */
  const childrenArray = useMemo(
    () => React.Children.toArray(children),
    [children],
  );
  /** 子项总数 */
  const total = childrenArray.length;

  /** 当前可见项数量（首帧全部可见，测量后再折叠） */
  const [visibleCount, setVisibleCount] = useState<number>(total);
  /** 溢出面板开合 */
  const [overflowOpen, setOverflowOpen] = useState(false);

  /** 可见数量写入（无变化时跳过，避免无谓重渲染） */
  const updateVisibleCount = useCallback((next: number) => {
    setVisibleCount((prev) => (prev === next ? prev : next));
  }, []);

  /** 登记可见项 DOM 引用（隐藏项被卸载时移除） */
  const registerItem = useCallback(
    (index: number) => (el: HTMLElement | null) => {
      if (el) {
        itemRefsRef.current.set(String(index), el);
      } else {
        itemRefsRef.current.delete(String(index));
      }
    },
    [],
  );

  /** 重新计算可见项：可用宽度取「右侧区域左缘」，与左侧项显隐无关 */
  const recompute = useCallback(() => {
    const container = containerRef.current;
    if (!container) {
      return;
    }

    // info 竖向菜单栏宽度固定，3 项不会横向溢出，全部展示
    if (!isMenuBarHorizontalPosition(menuBarPosition)) {
      updateVisibleCount(total);
      return;
    }

    const contentEl = container.closest(
      '[data-menu-bar-content="true"]',
    ) as HTMLElement | null;
    const rightEl = contentEl?.querySelector(
      '[data-menu-bar-right-section="true"]',
    ) as HTMLElement | null;
    if (!contentEl || !rightEl) {
      updateVisibleCount(total);
      return;
    }

    // info 首次（或子项数量变化）在全部可见时测量一次自然宽度并缓存
    if (itemWidthsRef.current.length !== total) {
      const widths: number[] = [];
      for (let i = 0; i < total; i += 1) {
        const el = itemRefsRef.current.get(String(i));
        if (!el) {
          // info 尚有项未挂载，先全部展示，待下一轮测量
          updateVisibleCount(total);
          return;
        }
        const width = el.getBoundingClientRect().width;
        if (width <= 0) {
          updateVisibleCount(total);
          return;
        }
        widths.push(width);
      }
      itemWidthsRef.current = widths;
    }

    const widths = itemWidthsRef.current;
    if (widths.length !== total) {
      updateVisibleCount(total);
      return;
    }

    // info 可用宽度 = 右侧区域左缘 − 容器左缘 − 安全余量，右侧区域不受左侧显隐影响
    const containerLeft = container.getBoundingClientRect().left;
    const rightLeft = rightEl.getBoundingClientRect().left;
    const available = rightLeft - containerLeft - EDGE_RESERVE;

    const totalWidth =
      widths.reduce((sum, width) => sum + width, 0) +
      ITEM_GAP * Math.max(total - 1, 0);

    // info 全部放得下 → 不折叠
    if (totalWidth <= available) {
      updateVisibleCount(total);
      return;
    }

    // info 需要溢出按钮：逐项累加，预留按钮宽度与间距
    let used = 0;
    let count = 0;
    for (let i = 0; i < total; i += 1) {
      const next = used + (i > 0 ? ITEM_GAP : 0) + widths[i];
      if (next + ITEM_GAP + OVERFLOW_BTN_WIDTH <= available) {
        used = next;
        count = i + 1;
      } else {
        break;
      }
    }
    updateVisibleCount(count);
  }, [menuBarPosition, total, updateVisibleCount]);

  useEffect(() => {
    recompute();

    const container = containerRef.current;
    const contentEl = container?.closest(
      '[data-menu-bar-content="true"]',
    ) as HTMLElement | null;
    const rightEl = contentEl?.querySelector(
      '[data-menu-bar-right-section="true"]',
    ) as HTMLElement | null;
    if (!contentEl || !rightEl) {
      return undefined;
    }

    // info 只观察稳定基准（内容区与右侧区域），不观察自身以免触发振荡
    const ro = new ResizeObserver(() => recompute());
    ro.observe(contentEl);
    ro.observe(rightEl);

    return () => ro.disconnect();
  }, [recompute]);

  /** 折叠项数量 */
  const overflowCount = total - visibleCount;
  /** 是否全部放得下（首次渲染前尚未测量时按全部可见处理，避免闪烁） */
  const shownCount = itemWidthsRef.current.length === total ? visibleCount : total;

  return (
    <Container ref={containerRef} $position={menuBarPosition}>
      {/* 仅渲染可见项；折叠项仅在溢出面板展开时挂载，避免重复实例 */}
      {childrenArray.slice(0, shownCount).map((node, index) => (
        <ItemSlot
          key={index}
          ref={registerItem(index)}
          $vertical={isMenuBarVerticalPosition(menuBarPosition)}
        >
          {node}
        </ItemSlot>
      ))}

      {overflowCount > 0 ? (
        <Popover
          open={overflowOpen}
          onOpenChange={setOverflowOpen}
          trigger="click"
          placement={popupPlacement}
          color={'var(--theme-glass-bg)'}
          destroyOnHidden
          arrow={false}
          motion={{ motionName: 'wacos-panel' }}
          styles={{
            root: { marginTop: 6, minWidth: 160 },
            container: { padding: 0, background: 'var(--theme-glass-bg)' },
          }}
          getPopupContainer={() =>
            document.querySelector(
              '[data-menu-bar-popup-container="true"]',
            ) as HTMLElement
          }
          zIndex={10001}
          content={
            <OverflowPanel>
              {childrenArray.slice(shownCount).map((node, i) => (
                <OverflowRow key={i}>{node}</OverflowRow>
              ))}
            </OverflowPanel>
          }
        >
          <MenuBarHighlight
            $position={menuBarPosition}
            type="button"
            title="更多"
            aria-label="更多菜单项"
            $active={overflowOpen}
          >
            <IconPack Comp={More} size={14} />
          </MenuBarHighlight>
        </Popover>
      ) : null}
    </Container>
  );
};

MenuBarOverflow.displayName = 'MenuBarOverflow';

const Container = styled.div<{ $position: MenuBarPosition }>`
  display: flex;
  align-items: center;
  gap: 2px;
  min-width: 0;

  ${(p) =>
    !isMenuBarHorizontalPosition(p.$position)
      ? `
    flex-direction: column;
    gap: 4px;
    width: 100%;
  `
      : ''}
`;

/* info 单项占位：保持自身宽度，供溢出测量与折叠切片复用。
   竖排时槽位 stretch 拉满行宽：内部胶囊 width:calc(100%-4px) 的百分比
   需要确定宽度的父级，否则 fit-content 循环解析导致图标不居中 */
const ItemSlot = styled.div<{ $vertical: boolean }>`
  display: inline-flex;
  align-items: center;
  ${({ $vertical }) =>
    $vertical
      ? `
    align-self: stretch;
    justify-content: center;
  `
      : ''}
`;

/* info 溢出面板：Golden Gate » 弹出菜单容器（menubar.rs:1817 同口径），
   玻璃底圆角 + 纵向排列折叠项 */
const OverflowPanel = styled.div`
  display: flex;
  flex-direction: column;
  min-width: 160px;
  padding: 4px;
  border-radius: 10px;
  overflow: hidden;
`;

const OverflowRow = styled.div`
  display: flex;
  align-items: center;
  width: 100%;
`;
