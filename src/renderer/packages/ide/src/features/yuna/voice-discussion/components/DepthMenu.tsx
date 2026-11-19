/**
 * 讨论深度三档下拉：轻量 1 · 快速推进 / 标准 2 · 默认 / 深度 3 · 深入推演。
 * 选中项打 ✓，点击菜单外部自动关闭（document mousedown 监听）。
 */

import { useEffect, useRef } from 'react';
import type { DiscussionDepth } from '../../../../../../../../shared/ide/discussionSettings';
import { useI18n } from '../../i18n';

/** 深度选项文案键 */
interface DepthOption {
  /** 深度值 */
  depth: DiscussionDepth;
  /** 主文案键 */
  labelKey: string;
  /** 副文案键 */
  subKey: string;
}

/** 三档选项（depth 取值 1/2/3，与主进程契约一致） */
const DEPTH_OPTIONS: DepthOption[] = [
  { depth: 1, labelKey: 'vc.depth1', subKey: 'vc.depth1Sub' },
  { depth: 2, labelKey: 'vc.depth2', subKey: 'vc.depth2Sub' },
  { depth: 3, labelKey: 'vc.depth3', subKey: 'vc.depth3Sub' },
];

/** 深度菜单入参 */
interface DepthMenuProps {
  /** 当前深度（选中态） */
  depth: DiscussionDepth;
  /** 选中回调（父级负责 POST setDepth 并关菜单） */
  onSelect: (depth: DiscussionDepth) => void;
  /** 点击外部关闭回调 */
  onDismiss: () => void;
}

/** 深度菜单组件 */
export function DepthMenu({ depth, onSelect, onDismiss }: DepthMenuProps) {
  const { t } = useI18n();
  /** 菜单根引用（点击外部判定） */
  const rootRef = useRef<HTMLDivElement | null>(null);

  // info 点击菜单外部关闭：mousedown 捕获挂载期监听
  useEffect(() => {
    /** 文档按下回调（目标不在菜单内即关闭） */
    const handleMouseDown = (e: MouseEvent): void => {
      if (rootRef.current && e.target instanceof Node && !rootRef.current.contains(e.target)) {
        onDismiss();
      }
    };
    document.addEventListener('mousedown', handleMouseDown);
    return () => {
      document.removeEventListener('mousedown', handleMouseDown);
    };
  }, [onDismiss]);

  return (
    <div className="ref-vc-depthmenu" ref={rootRef}>
      {DEPTH_OPTIONS.map((option) => (
        <button
          key={option.depth}
          type="button"
          className={`ref-vc-depthmenu-item${depth === option.depth ? ' is-selected' : ''}`}
          onClick={() => onSelect(option.depth)}
        >
          <span className="ref-vc-depthmenu-label">{t(option.labelKey)}</span>
          <span className="ref-vc-depthmenu-sub">{t(option.subKey)}</span>
          <span className="ref-vc-depthmenu-check" aria-hidden="true">
            {depth === option.depth ? '✓' : ''}
          </span>
        </button>
      ))}
    </div>
  );
}
