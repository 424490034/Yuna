/** DSH input-trigger 候选菜单：复用 IDE 浮层视觉语言并保持 Composer 焦点。 */
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from 'react';
import type { DshInputTriggerController } from './dshInputTriggerController';
import type { InputTriggerCrumb, PickAction } from './dshInputTriggerTypes';
import type { TriggerMenuState } from './dshInputTriggerMenu';

interface DshTriggerMenuProps {
  readonly controller: DshInputTriggerController;
  readonly menu: TriggerMenuState;
  readonly headers: ReadonlyMap<string, readonly InputTriggerCrumb[]>;
}

const MAX_HEIGHT = 400;
const TOP_MARGIN = 84;
const menuStyle: CSSProperties = {
  position: 'absolute', left: 0, right: 0, bottom: 'calc(100% + 8px)', zIndex: 40,
  maxHeight: MAX_HEIGHT, overflow: 'hidden', display: 'flex', flexDirection: 'column',
};
const viewportStyle: CSSProperties = { minHeight: 0, overflowY: 'auto' };
const overflowStyle: CSSProperties = {
  position: 'absolute', right: 14, bottom: 4, left: 4, height: 16, pointerEvents: 'none',
  background: 'linear-gradient(to bottom, transparent, var(--surface-popover-bg, var(--void-bg-2)))',
};
const sectionStyle: CSSProperties = {
  padding: '6px 12px 3px', fontSize: 11, fontWeight: 600, color: 'var(--text-3)',
};
const aliasStyle: CSSProperties = { marginLeft: 8, fontSize: 12, color: 'var(--text-3)' };
const trailingStyle: CSSProperties = { marginLeft: 'auto', display: 'flex', alignItems: 'center', gap: 6 };
const drillStyle: CSSProperties = { display: 'inline-flex', alignItems: 'center', padding: '2px 5px', cursor: 'pointer' };

function optionId(source: string, index: number): string { return `dsh-trigger-option-${source}-${index}`; }
function glyph(icon: 'file' | 'folder' | 'session' | undefined): string {
  return icon === 'file' ? '▧' : icon === 'folder' ? '▱' : icon === 'session' ? '◈' : '·';
}

/** 菜单只发事件，不直接改草稿；所有编辑仍经 controller 与 executor。 */
export function DshTriggerMenu({ controller, menu, headers }: DshTriggerMenuProps) {
  const shellRef = useRef<HTMLDivElement>(null);
  const viewportRef = useRef<HTMLDivElement>(null);
  const [maxHeight, setMaxHeight] = useState(MAX_HEIGHT);
  const [hasOverflowBelow, setHasOverflowBelow] = useState(false);
  const updateOverflowHint = useCallback((): void => {
    const viewport = viewportRef.current;
    setHasOverflowBelow(viewport !== null
      && viewport.scrollTop + viewport.clientHeight < viewport.scrollHeight - 1);
  }, []);

  // 浮层在 Composer 上方增长。每次候选/分组或高度变化后，用真实锚点位置把
  // 菜单夹在会话标题以下，避免列表顶到应用栏或被视口裁掉。
  useLayoutEffect(() => {
    if (!menu.open) return;
    const element = shellRef.current;
    if (element === null) return;
    const rect = element.getBoundingClientRect();
    const available = Math.max(120, Math.floor(rect.bottom - TOP_MARGIN));
    const next = Math.min(MAX_HEIGHT, available);
    setMaxHeight(current => current === next ? current : next);
    updateOverflowHint();
  }, [menu, maxHeight, updateOverflowHint]);

  // Composer 保持焦点，浏览器不会自动滚动键盘高亮项，因此由浮层显式处理。
  useEffect(() => {
    if (!menu.open || menu.highlight === null) return;
    document.getElementById(optionId(menu.highlight.source, menu.highlight.index))
      ?.scrollIntoView?.({ block: 'nearest' });
  }, [menu.open, menu.highlight]);

  // 关闭判定与官方 combobox 相同：菜单及整个 Composer 卡片都属于保留区域，
  // 其余区域按下指针即关闭。data-composer-card 由共享 Composer 根节点提供。
  useEffect(() => {
    if (!menu.open) return;
    const onPointerDown = (event: PointerEvent): void => {
      const target = event.target;
      if (!(target instanceof Node) || shellRef.current?.contains(target)) return;
      const composerCard = shellRef.current?.closest('[data-composer-card]');
      if (composerCard?.contains(target)) return;
      controller.dismiss();
    };
    document.addEventListener('pointerdown', onPointerDown, true);
    return () => document.removeEventListener('pointerdown', onPointerDown, true);
  }, [menu.open, controller]);

  if (!menu.open) return null;
  const pick = (source: string, index: number, action: PickAction = 'pick'): void => controller.pick(source, index, action);
  const visibleGroups = menu.groups.filter(group => group.status !== 'ready' || group.items.length > 0);

  return (
    <div ref={shellRef} className="ref-at-menu ref-dsh-trigger-menu" style={{ ...menuStyle, maxHeight }}
      data-trigger-menu="" data-overflow-below={hasOverflowBelow || undefined}>
      {visibleGroups.map(group => {
        const trail = headers.get(group.source);
        return trail === undefined || trail.length === 0 ? null : (
          <nav key={group.source} className="ref-at-menu-breadcrumb" aria-label="菜单路径">
            {trail.map((crumb, index) => (
              <button key={`${crumb.value}-${index}`} type="button" disabled={crumb.current === true}
                aria-current={crumb.current === true ? 'location' : undefined}
                onMouseDown={(event) => { event.preventDefault(); controller.pickCrumb(group.source, index); }}>
                {index > 0 ? <span aria-hidden="true" style={{ marginRight: 4 }}>›</span> : null}{crumb.label}
              </button>
            ))}
          </nav>
        );
      })}
      <div ref={viewportRef} style={viewportStyle} role="listbox" aria-label="候选建议"
        aria-activedescendant={menu.highlight !== null
          ? optionId(menu.highlight.source, menu.highlight.index) : undefined}
        onScroll={updateOverflowHint}>
        {visibleGroups.map(group => {
          const sectioned = group.items.some(item => item.section !== undefined);
          return (
            <section key={group.source} className="ref-dsh-trigger-group" data-source={group.source}>
              {group.showGroupTitle !== false && !sectioned
                ? <div className="ref-slash-menu-section-head" role="presentation">{group.source}</div> : null}
              {group.status === 'pending' && group.items.length === 0
                ? <div className="ref-at-menu-loading-hint" role="status">加载中…</div> : null}
              {group.items.map((candidate, index) => {
                const highlighted = menu.highlight?.source === group.source && menu.highlight.index === index;
                const Icon = typeof candidate.icon === 'function' ? candidate.icon : null;
                const showAlias = candidate.label !== undefined
                  && candidate.label.toLowerCase() !== candidate.name.toLowerCase();
                const previousSection = group.items[index - 1]?.section;
                return (
                  <div key={`${candidate.name}-${index}`}>
                    {candidate.section !== undefined && candidate.section !== previousSection
                      ? <div style={sectionStyle} role="presentation">{candidate.section}</div> : null}
                    <button id={optionId(group.source, index)} type="button" role="option"
                      aria-selected={highlighted}
                      className={`ref-at-menu-row${highlighted ? ' is-active' : ''}`}
                      onMouseDown={(event) => { event.preventDefault(); pick(group.source, index); }}
                      onMouseMove={highlighted ? undefined : () => controller.hover(group.source, index)}>
                      <span className="ref-at-menu-row-ico" aria-hidden="true">
                        {Icon !== null ? <Icon size={14} /> : glyph(typeof candidate.icon === 'string' ? candidate.icon : undefined)}
                      </span>
                      <span className="ref-at-menu-row-text">
                        <span className="ref-at-menu-row-label">{candidate.label ?? candidate.name}</span>
                        {showAlias ? <span style={aliasStyle}>{candidate.name}</span> : null}
                        {candidate.description ?? candidate.hint ? (
                          <span className="ref-at-menu-row-sub">{candidate.description ?? candidate.hint}</span>
                        ) : null}
                      </span>
                      {candidate.drill === true ? (
                        <span style={trailingStyle}>
                          <span className="ref-at-menu-kbd" aria-hidden="true">Tab</span>
                          <span role="button" aria-label="下钻" style={drillStyle}
                            onMouseDown={(event) => { event.preventDefault(); event.stopPropagation(); pick(group.source, index, 'drill'); }}>
                            ›
                          </span>
                        </span>
                      ) : null}
                    </button>
                  </div>
                );
              })}
            </section>
          );
        })}
      </div>
      {hasOverflowBelow ? <div aria-hidden="true" style={overflowStyle} /> : null}
    </div>
  );
}
