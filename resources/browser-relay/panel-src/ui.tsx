// info 侧栏共享 UI 原语：Esc 路由、外部点击关闭、按钮、开关、菜单与底部面板
import { Check, Search, X } from 'lucide-react';
import type { KeyboardEvent as ReactKeyboardEvent, ReactNode, Ref } from 'react';
import {
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
} from 'react';

/** 打开中的浮层关闭函数栈，内层在栈尾 */
const escapeStack: Array<() => void> = [];

/** 全局 Esc 处理：优先关闭最内层浮层 */
function onGlobalKeyDown(event: KeyboardEvent): void {
  if (event.key !== 'Escape' || event.isComposing) {
    return;
  }
  const top = escapeStack[escapeStack.length - 1];
  if (top === undefined) {
    return;
  }
  event.preventDefault();
  event.stopPropagation();
  top();
}

/**
 * 把 close 注册为当前层的 Esc 关闭动作
 * @param active 是否启用
 * @param close 关闭回调
 */
export function useEscape(active: boolean, close: () => void): void {
  const latest = useRef(close);
  latest.current = close;
  useEffect(() => {
    if (!active) {
      return;
    }
    const handler = (): void => latest.current();
    escapeStack.push(handler);
    return () => {
      const index = escapeStack.lastIndexOf(handler);
      if (index >= 0) {
        escapeStack.splice(index, 1);
      }
    };
  }, [active]);
}

/** 安装全局 Esc 监听（仅一次） */
export function useEscapeListener(): void {
  useEffect(() => {
    window.addEventListener('keydown', onGlobalKeyDown, true);
    return () => window.removeEventListener('keydown', onGlobalKeyDown, true);
  }, []);
}

/**
 * 在 ref 外部按下指针时触发关闭
 * @param ref 浮层根引用
 * @param active 是否启用
 * @param close 关闭回调
 */
export function useOutsidePress(ref: { current: HTMLElement | null }, active: boolean, close: () => void): void {
  const latest = useRef(close);
  latest.current = close;
  useEffect(() => {
    if (!active) {
      return;
    }
    const onDown = (event: PointerEvent): void => {
      const root = ref.current;
      if (root === null || !(event.target instanceof Element)) {
        return;
      }
      if (!root.contains(event.target)) {
        latest.current();
      }
    };
    document.addEventListener('pointerdown', onDown, true);
    return () => document.removeEventListener('pointerdown', onDown, true);
  }, [active, ref]);
}

/** 纯图标按钮属性 */
export interface IconButtonProps {
  label: string;
  onClick(): void;
  children: ReactNode;
  active?: boolean;
  disabled?: boolean;
  className?: string;
}

/** 28px 幽灵图标按钮（原生 title + aria-label） */
export function IconButton(props: IconButtonProps): ReactNode {
  const className = `relay-icon-btn${props.active ? ' is-on' : ''}${props.className ? ` ${props.className}` : ''}`;
  return (
    <button
      type="button"
      className={className}
      aria-label={props.label}
      title={props.label}
      disabled={props.disabled}
      onClick={props.onClick}
    >
      {props.children}
    </button>
  );
}

/** 开关属性 */
export interface ToggleProps {
  checked: boolean;
  onChange(next: boolean): void;
  label: string;
  disabled?: boolean;
}

/** 36×20 开关 */
export function Toggle(props: ToggleProps): ReactNode {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={props.checked}
      aria-label={props.label}
      disabled={props.disabled}
      className={`relay-toggle${props.checked ? ' is-on' : ''}`}
      onClick={() => props.onChange(!props.checked)}
    >
      <span className="relay-toggle-thumb" />
    </button>
  );
}

/** 菜单中的一行 */
export type MenuEntry =
  | {
      kind: 'item';
      id: string;
      label: string;
      icon?: ReactNode;
      meta?: string;
      description?: string;
      checked?: boolean;
      danger?: boolean;
      disabled?: boolean;
      trailing?: { label: string; icon: ReactNode; onClick(): void };
      onSelect?(): void;
    }
  | { kind: 'separator'; id: string }
  | { kind: 'caption'; id: string; label: string };

/** 供持焦输入框主动驱动菜单键盘 */
export interface MenuHandle {
  handleKey(event: ReactKeyboardEvent | KeyboardEvent): boolean;
}

type MenuItem = Extract<MenuEntry, { kind: 'item' }>;

/** 选出可选项 */
function selectable(entries: readonly MenuEntry[]): MenuItem[] {
  return entries.filter((entry): entry is MenuItem => entry.kind === 'item' && entry.disabled !== true);
}

/** 菜单属性 */
export interface MenuProps {
  entries: readonly MenuEntry[];
  onClose(): void;
  handle?: Ref<MenuHandle>;
  autoFocus?: boolean;
  className?: string;
  empty?: string;
  search?: { value: string; placeholder: string; onChange(value: string): void };
  onActiveChange?(id: string | null): void;
}

/** 弹出菜单：↑/↓ 移动、Enter/Tab 选中、Esc 关闭 */
export function Menu(props: MenuProps): ReactNode {
  const { entries, onClose, search, onActiveChange } = props;
  const rootRef = useRef<HTMLDivElement | null>(null);
  const searchRef = useRef<HTMLInputElement | null>(null);
  const items = selectable(entries);
  const [activeId, setActiveId] = useState<string | null>(items[0]?.id ?? null);
  const active = items.find((item) => item.id === activeId) ?? items[0] ?? null;

  useEffect(() => {
    if (active?.id !== activeId) {
      setActiveId(active?.id ?? null);
    }
  }, [active, activeId]);

  useEffect(() => {
    onActiveChange?.(active?.id ?? null);
  }, [active, onActiveChange]);

  useEscape(true, onClose);
  useOutsidePress(rootRef, true, onClose);
  useEffect(() => {
    if (props.autoFocus) {
      (searchRef.current ?? rootRef.current)?.focus();
    }
  }, [props.autoFocus]);

  const pick = (item: MenuItem): void => {
    item.onSelect?.();
    onClose();
  };

  const handleKey = (event: ReactKeyboardEvent | KeyboardEvent): boolean => {
    if (event.metaKey || event.ctrlKey || event.altKey) {
      return false;
    }
    const index = items.findIndex((item) => item.id === (active?.id ?? null));
    const move = (next: number): void => {
      const target = items[Math.max(0, Math.min(items.length - 1, next))];
      if (target !== undefined) {
        setActiveId(target.id);
      }
    };
    switch (event.key) {
      case 'ArrowDown':
        move(index + 1);
        return true;
      case 'ArrowUp':
        move(index - 1);
        return true;
      case 'Enter':
      case 'Tab': {
        const target = items[index] ?? items[0];
        if (target === undefined) {
          return false;
        }
        pick(target);
        return true;
      }
      default:
        return false;
    }
  };
  useImperativeHandle(props.handle, () => ({ handleKey }));

  const rows =
    items.length === 0 && props.empty !== undefined ? (
      <div className="relay-menu-empty">{props.empty}</div>
    ) : (
      entries.map((entry) => {
        if (entry.kind === 'separator') {
          return <div key={entry.id} className="relay-menu-sep" role="separator" />;
        }
        if (entry.kind === 'caption') {
          return (
            <div key={entry.id} className="relay-menu-caption">
              {entry.label}
            </div>
          );
        }
        const isActive = entry.id === (active?.id ?? null);
        return (
          <div
            key={entry.id}
            role="menuitem"
            tabIndex={-1}
            aria-disabled={entry.disabled}
            data-active={isActive || undefined}
            className={`relay-menu-row${entry.danger ? ' is-danger' : ''}`}
            ref={(node) => {
              if (isActive && node !== null) {
                node.scrollIntoView({ block: 'nearest' });
              }
            }}
            onPointerMove={() => {
              if (!entry.disabled && !isActive) {
                setActiveId(entry.id);
              }
            }}
            onClick={() => {
              if (!entry.disabled) {
                pick(entry);
              }
            }}
          >
            {entry.icon !== undefined ? <span className="relay-menu-icon">{entry.icon}</span> : null}
            <span className="relay-menu-copy">
              <span className="relay-menu-label">{entry.label}</span>
              {entry.description !== undefined ? <span className="relay-menu-desc">{entry.description}</span> : null}
            </span>
            {entry.meta !== undefined ? <span className="relay-menu-meta">{entry.meta}</span> : null}
            {entry.trailing !== undefined ? (
              <button
                type="button"
                className="relay-menu-trailing"
                aria-label={entry.trailing.label}
                title={entry.trailing.label}
                onClick={(event) => {
                  event.stopPropagation();
                  entry.trailing?.onClick();
                }}
              >
                {entry.trailing.icon}
              </button>
            ) : null}
            {entry.checked ? <Check size={14} className="relay-menu-check" /> : null}
          </div>
        );
      })
    );

  return (
    <div
      ref={rootRef}
      className={`relay-menu${search === undefined ? '' : ' has-search'}${props.className ? ` ${props.className}` : ''}`}
      role="menu"
      tabIndex={-1}
      onKeyDown={(event) => {
        if (!props.autoFocus || event.nativeEvent.isComposing) {
          return;
        }
        if (handleKey(event)) {
          event.preventDefault();
        }
      }}
    >
      {search === undefined ? (
        rows
      ) : (
        <>
          <label className="relay-menu-search">
            <Search size={14} />
            <input
              ref={searchRef}
              value={search.value}
              placeholder={search.placeholder}
              aria-label={search.placeholder}
              spellCheck={false}
              autoComplete="off"
              onChange={(event) => {
                setActiveId(null);
                search.onChange(event.target.value);
              }}
            />
          </label>
          <div className="relay-menu-scroll">{rows}</div>
        </>
      )}
    </div>
  );
}

/** 底部面板属性 */
export interface SheetProps {
  title: ReactNode;
  onClose(): void;
  onSubmit?(): void;
  footer?: ReactNode;
  full?: boolean;
  headerExtra?: ReactNode;
  closeLabel?: string;
  children: ReactNode;
}

/** 底部面板：Esc 关闭、点击遮罩关闭、非输入框内 Enter 提交 */
export function Sheet(props: SheetProps): ReactNode {
  const { onClose, onSubmit } = props;
  useEscape(true, onClose);
  const ref = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    const first = ref.current?.querySelector<HTMLElement>('[data-autofocus]');
    (first ?? ref.current)?.focus();
  }, []);
  return (
    <div className="relay-sheet-layer">
      <div className="relay-sheet-backdrop" onClick={onClose} />
      <div
        ref={ref}
        className={`relay-sheet${props.full ? ' is-full' : ''}`}
        role="dialog"
        aria-modal="true"
        tabIndex={-1}
        onKeyDown={(event) => {
          if (event.key !== 'Enter' || onSubmit === undefined || event.nativeEvent.isComposing) {
            return;
          }
          const target = event.target;
          if (
            target instanceof HTMLTextAreaElement ||
            target instanceof HTMLInputElement ||
            target instanceof HTMLSelectElement ||
            target instanceof HTMLButtonElement ||
            (target instanceof HTMLElement && target.isContentEditable)
          ) {
            return;
          }
          event.preventDefault();
          onSubmit();
        }}
      >
        <div className="relay-sheet-head">
          <div className="relay-sheet-title">{props.title}</div>
          {props.headerExtra}
          <button type="button" className="relay-icon-btn" aria-label={props.closeLabel ?? '关闭'} title={props.closeLabel ?? '关闭'} onClick={onClose}>
            <X size={14} />
          </button>
        </div>
        <div className="relay-sheet-body">{props.children}</div>
        {props.footer !== undefined ? <div className="relay-sheet-foot">{props.footer}</div> : null}
      </div>
    </div>
  );
}

/** 分段选择属性 */
export interface SegmentedProps<T extends string> {
  value: T;
  options: readonly { value: T; label: string }[];
  label: string;
  onChange(value: T): void;
}

/** 分段单选组 */
export function Segmented<T extends string>(props: SegmentedProps<T>): ReactNode {
  return (
    <div className="relay-segmented" role="radiogroup" aria-label={props.label}>
      {props.options.map((option) => (
        <button
          key={option.value}
          type="button"
          role="radio"
          aria-checked={option.value === props.value}
          className={`relay-segment${option.value === props.value ? ' is-on' : ''}`}
          onClick={() => props.onChange(option.value)}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}
