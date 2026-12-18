/**
 * dshPrimitivesMenu — 锚定下拉菜单原语（渲染层宿主等价实现）。
 *
 * 官方 Menu 消费子集（dshmarket 实测）：
 *   { open, onClose, onSelect, selectedId?/selectedIds?, align?: 'start'|'end',
 *     portal?: boolean, anchor: ReactElement, items: MenuEntry[] }
 *   items：{id, label} 行 / {type:'separator', id} 分隔线 / {type:'label', id, text} 标题
 *
 * 宿主口径：
 *   - 弹层 fixed 定位贴 anchor（side 'bottom'；空间不足向上翻转），portal 时挂
 *     document.body（每窗口独立 document，不跨窗）
 *   - 受控 open；点击弹层外关闭、Escape 关闭；选中行自动关闭（官方选中即收起）
 *   - selection 'check'：选中行左侧 ✓ 标记（官方默认）
 *   - 视觉用 --void-* 令牌（卡片面 + 描边 + 阴影）
 */
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import styled from 'styled-components';

/** 菜单条目（官方 MenuEntry 消费子集） */
export interface DshMenuEntry {
  /** 条目 id（onSelect 回传） */
  id?: string;
  /** 条目类型（缺省为可选行） */
  type?: 'separator' | 'label';
  /** 行文本（label 行 / 标题行 text） */
  label?: ReactNode;
  /** 标题行文本 */
  text?: string;
  /** 是否禁用（行不可激活） */
  disabled?: boolean;
}

/** 菜单 props（官方消费子集） */
export interface DshMenuProps {
  /** 是否打开（受控） */
  open: boolean;
  /** 锚点元素（单个 React 元素） */
  anchor: ReactNode;
  /** 菜单条目表 */
  items?: readonly DshMenuEntry[];
  /** 选中回调（传条目 id） */
  onSelect?: (id: string) => void;
  /** 关闭回调（外部点击 / Escape / 选中后触发） */
  onClose?: () => void;
  /** 单选 id（简写形态） */
  selectedId?: string;
  /** 多选 id 集合 */
  selectedIds?: readonly string[];
  /** 锚点定位（start 靠左 / end 靠右；缺省 start） */
  align?: 'start' | 'end';
  /** 是否挂 document.body（逃逸裁剪容器；缺省原地渲染） */
  portal?: boolean;
}

/** 弹层表面（卡片面 + 描边 + 阴影；翻转向上时向上展开） */
const MenuSurface = styled.div<{ $x: number; $y: number; $minWidth: number | null; $flipUp: boolean }>`
  position: fixed;
  left: ${(p) => `${p.$x}px`};
  top: ${(p) => `${p.$y}px`};
  transform: ${(p) => (p.$flipUp ? 'translateY(-100%)' : undefined)};
  z-index: 1200;
  min-width: ${(p) => (p.$minWidth === null ? '160px' : `${p.$minWidth}px`)};
  max-width: min(360px, calc(100vw - 24px));
  max-height: min(420px, calc(100vh - 24px));
  overflow-y: auto;
  padding: 6px;
  border: 1px solid var(--void-border-soft);
  border-radius: var(--void-radius-lg);
  background: var(--void-bg-1);
  box-shadow: var(--void-shadow-card);
`;

/** 分组标题行 */
const MenuLabelRow = styled.div`
  padding: 6px 10px 4px;
  color: var(--void-fg-3);
  font-size: var(--void-font-size-xs);
  font-weight: var(--void-font-weight-medium);
  letter-spacing: 0.02em;
  user-select: none;
`;

/** 分隔线 */
const MenuSeparatorRow = styled.div`
  height: 1px;
  margin: 4px 6px;
  background: var(--void-border-soft);
`;

/** 可选行（hover 反馈 + 选中勾标） */
const MenuOptionRow = styled.button<{ $selected: boolean }>`
  display: flex;
  align-items: center;
  gap: 8px;
  width: 100%;
  padding: 6px 10px;
  border: 0;
  border-radius: var(--void-radius-md);
  background: transparent;
  color: var(--void-fg-0);
  font-size: var(--void-font-size-sm);
  text-align: left;
  cursor: pointer;
  &:hover:not(:disabled) {
    background: var(--void-hover-bg);
  }
  &:disabled {
    color: var(--void-fg-3);
    cursor: not-allowed;
  }
`;

/** 选中勾标（未选中占位同宽） */
const MenuCheck = styled.span<{ $selected: boolean }>`
  display: inline-grid;
  place-items: center;
  flex: none;
  width: 14px;
  color: ${(p) => (p.$selected ? 'var(--void-accent)' : 'transparent')};
`;

/** 行文本容器（溢出省略） */
const MenuOptionText = styled.span`
  min-width: 0;
`;

/**
 * 锚定下拉菜单（官方 Menu 等价）
 *
 * @param props 菜单 props
 * @returns 锚点 + 弹层（open 时渲染）
 */
export function DshMenu(props: DshMenuProps): ReactNode {
  const { open, anchor, items, onSelect, onClose, selectedId, selectedIds, align = 'start', portal = false } = props;
  /** 锚点 DOM（定位与外点关闭判定） */
  const anchorRef = useRef<HTMLSpanElement | null>(null);
  /** 弹层 DOM（Escape 与键盘落点） */
  const surfaceRef = useRef<HTMLDivElement | null>(null);
  /** 锚点矩形（打开时测量；布局期计算避免闪跳） */
  const [anchorRect, setAnchorRect] = useState<{ x: number; y: number; bottom: number; width: number } | null>(null);
  /** 是否向上翻转（下方空间不足） */
  const [flipUp, setFlipUp] = useState(false);

  /** 选中 id 集合（selectedId 简写并入） */
  const selectedSet = useMemo(() => {
    const set = new Set<string>(selectedIds ?? []);
    if (typeof selectedId === 'string') {
      set.add(selectedId);
    }
    return set;
  }, [selectedId, selectedIds]);

  /** 测量锚点并按视口空间定翻转（open 变化与窗口变化时重算） */
  const measure = useCallback((): void => {
    const anchor = anchorRef.current;
    if (!anchor) {
      return;
    }
    const rect = anchor.getBoundingClientRect();
    const flip = rect.bottom + 8 + 120 > window.innerHeight && rect.top - 8 - 120 >= 0;
    setAnchorRect({ x: rect.left, y: rect.top, bottom: rect.bottom, width: rect.width });
    setFlipUp(flip);
  }, []);

  // info open 变化时测量（useLayoutEffect：首帧即定位，避免闪跳）
  useLayoutEffect(() => {
    if (open) {
      measure();
      window.addEventListener('resize', measure);
      window.addEventListener('scroll', measure, true);
      return () => {
        window.removeEventListener('resize', measure);
        window.removeEventListener('scroll', measure, true);
      };
    }
    setAnchorRect(null);
    return undefined;
  }, [open, measure]);

  /** Escape 关闭 + 外点关闭（pointerdown 落点不在弹层与锚点内） */
  useEffect(() => {
    if (!open) {
      return undefined;
    }
    const onKeydown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        onClose?.();
      }
    };
    const onPointerdown = (event: PointerEvent): void => {
      const target = event.target as Node | null;
      if (surfaceRef.current?.contains(target) || anchorRef.current?.contains(target)) {
        return;
      }
      onClose?.();
    };
    document.addEventListener('keydown', onKeydown, true);
    document.addEventListener('pointerdown', onPointerdown, true);
    return () => {
      document.removeEventListener('keydown', onKeydown, true);
      document.removeEventListener('pointerdown', onPointerdown, true);
    };
  }, [open, onClose]);

  /** 选中行：回传 id 后自动收起（官方选中即卸载行语义） */
  const activate = useCallback(
    (entry: DshMenuEntry): void => {
      if (entry.disabled || typeof entry.id !== 'string') {
        return;
      }
      onSelect?.(entry.id);
      onClose?.();
    },
    [onSelect, onClose],
  );

  /** 锚点元素（包裹一层 span 承接测量 ref，克隆子元素自身 ref 不受影响） */
  const anchorNode = <span ref={anchorRef}>{anchor}</span>;
  /** 弹层定位（start 靠左 / end 靠右；上下翻转由 $flipUp 承担） */
  const positioned =
    open && anchorRect !== null
      ? {
          x: align === 'end' ? Math.max(12, anchorRect.x + anchorRect.width - 300) : anchorRect.x,
          y: flipUp ? Math.max(12, anchorRect.y - 8) : anchorRect.bottom + 8,
        }
      : null;
  /** 菜单条目渲染 */
  const surface = open ? (
    <MenuSurface
      ref={surfaceRef}
      $x={positioned?.x ?? 0}
      $y={positioned?.y ?? 0}
      $minWidth={anchorRect?.width ?? null}
      $flipUp={flipUp}
      role="menu"
    >
      {(items ?? []).map((entry, index) => {
        const key = entry.id ?? `idx-${index}`;
        if (entry.type === 'separator') {
          return <MenuSeparatorRow key={key} role="separator" />;
        }
        if (entry.type === 'label') {
          return <MenuLabelRow key={key}>{entry.text ?? entry.label}</MenuLabelRow>;
        }
        return (
          <MenuOptionRow key={key} type="button" disabled={entry.disabled === true} $selected={selectedSet.has(key)} onClick={() => activate(entry)}>
            <MenuCheck $selected={selectedSet.has(key)} aria-hidden={selectedSet.has(key) ? undefined : true}>
              {selectedSet.has(key) ? '✓' : ''}
            </MenuCheck>
            <MenuOptionText>{entry.label}</MenuOptionText>
          </MenuOptionRow>
        );
      })}
    </MenuSurface>
  ) : null;

  if (!portal) {
    return (
      <>
        {anchorNode}
        {surface}
      </>
    );
  }
  return (
    <>
      {anchorNode}
      {surface !== null ? createPortal(surface, document.body) : null}
    </>
  );
}
