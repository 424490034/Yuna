/**
 * 会话水位线末尾按钮：展开剩余会话，全部显示后转为收起。
 */

import type { TFunction } from '../../../../../../agent-chat/src/i18n';

/** 水位线按钮属性。 */
interface Props {
  /** 翻译函数。 */
  readonly t: TFunction;
  /** 当前仍隐藏的会话数。 */
  readonly hiddenCount: number;
  /** 是否已全部显示。 */
  readonly expanded: boolean;
  /** 点击展开或收起。 */
  readonly onToggle: () => void;
  /** 额外定位类名。 */
  readonly className?: string;
}

/**
 * 渲染 DSH 风格的纯文字水位线按钮。
 * @param props 隐藏数量、展开状态与回调
 * @returns 水位线按钮
 */
export function SessionOverflowButton({
  t,
  hiddenCount,
  expanded,
  onToggle,
  className,
}: Props) {
  return (
    <button
      type="button"
      className={`ref-session-overflow-btn${className ? ` ${className}` : ''}`}
      aria-expanded={expanded}
      onClick={onToggle}
    >
      {expanded ? t('sessionList.collapse') : t('sessionList.expand', { count: hiddenCount })}
    </button>
  );
}
