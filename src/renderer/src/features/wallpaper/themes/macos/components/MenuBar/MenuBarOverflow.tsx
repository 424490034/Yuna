/**
 * 菜单栏溢出折叠（WacOS menubar.rs:1839,1817）：
 * 菜单项 `x + w > min(r − 8, lim_e)` 时停止绘制后续项；Golden Gate 以 `»`
 * （宽 14，menubar.rs:1817）承载放不下的项。这里用 ResizeObserver 测量
 * 左区可用宽度，放不下的子项折叠进 `»` 弹出面板。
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

type MeasuredChild = {
  key: string;
  node: React.ReactNode;
};

/** 溢出触发器保留的最小右缘空隙（menubar.rs:1839 r−8 同源收紧） */
const EDGE_RESERVE = 8;
/** 溢出按钮自身宽度预算（图标 14 + padding） */
const OVERFLOW_BTN_RESERVE = 34;

export const MenuBarOverflow: React.FC<MenuBarOverflowProps> = ({
  menuBarPosition,
  popupPlacement,
  children,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const itemRefsRef = useRef<Map<string, HTMLElement>>(new Map());
  const childrenArray = useMemo(
    () => React.Children.toArray(children) as MeasuredChild['node'][],
    [children],
  );
  const [overflowFrom, setOverflowFrom] = useState<number>(Infinity);

  // info 测量：各子项右缘超出可用右界的位置 → 折叠起点
  const measure = useCallback(() => {
    const container = containerRef.current;
    if (!container) return;
    const parent = container.parentElement;
    if (!parent) return;

    // 可用右界 = 父容器（MenuBarSection）右缘 − 余量
    const parentRect = parent.getBoundingClientRect();
    const limit = parentRect.right - EDGE_RESERVE;
    let nextFrom = Infinity;

    itemRefsRef.current.forEach((el) => {
      const r = el.getBoundingClientRect();
      // info 折叠起点：第一个自身右缘（含溢出按钮预算）越过 limit 的项
      if (r.right + OVERFLOW_BTN_RESERVE > limit) {
        const idx = Number(el.dataset.overflowIndex ?? '');
        if (Number.isFinite(idx) && idx < nextFrom) nextFrom = idx;
      }
    });

    setOverflowFrom((prev) => (prev === nextFrom ? prev : nextFrom));
  }, []);

  useEffect(() => {
    measure();
    const container = containerRef.current;
    const parent = container?.parentElement;
    if (!parent) return undefined;

    const ro = new ResizeObserver(() => measure());
    ro.observe(parent);
    childrenArray.forEach((_, i) => {
      const el = itemRefsRef.current.get(String(i));
      if (el) ro.observe(el);
    });

    return () => ro.disconnect();
  }, [childrenArray, measure]);

  const visibleCount =
    Number.isFinite(overflowFrom) ? overflowFrom : childrenArray.length;
  const overflowCount = childrenArray.length - visibleCount;

  const registerItem = useCallback(
    (index: number) => (el: HTMLElement | null) => {
      if (el) {
        el.dataset.overflowIndex = String(index);
        itemRefsRef.current.set(String(index), el);
      } else {
        itemRefsRef.current.delete(String(index));
      }
    },
    [],
  );

  const [overflowOpen, setOverflowOpen] = useState(false);

  return (
    <Container ref={containerRef} $position={menuBarPosition}>
      {/* 全量子项：折叠项隐藏占位（保持测量真实性） */}
      {childrenArray.map((node, index) => (
        <ItemSlot
          key={index}
          ref={registerItem(index)}
          $hidden={index >= visibleCount}
          $vertical={isMenuBarVerticalPosition(menuBarPosition)}
          aria-hidden={index >= visibleCount}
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
              {childrenArray.slice(visibleCount).map((node, i) => (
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

/* info 折叠项保留占位参与布局测量但不可见不可点；
   visibility:hidden 保持宽度，溢出语义与 WacOS「停止绘制」一致。
   竖排时槽位 stretch 拉满行宽：内部胶囊 width:calc(100%-4px) 的百分比
   需要确定宽度的父级，否则 fit-content 循环解析导致图标不居中 */
const ItemSlot = styled.div<{ $hidden: boolean; $vertical: boolean }>`
  display: inline-flex;
  align-items: center;
  ${({ $hidden }) =>
    $hidden
      ? `
    visibility: hidden;
    pointer-events: none;
    position: absolute;
    left: -9999px;
  `
      : ''}
  ${({ $vertical }) =>
    $vertical
      ? `
    align-self: stretch;
    justify-content: center;
  `
      : ''}
`;

/* info 溢出面板：Golden Gate » 弹出菜单容器（menubar.rs:1817 同源），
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

