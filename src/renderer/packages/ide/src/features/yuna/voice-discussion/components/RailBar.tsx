/**
 * Rail 折叠条：折叠行（焦点 ≤120 字省略 + 深度/模型/落盘芯片）+ 点击展开四行
 * （根问题/你已明确/当前理解/建议下一步，单行点击展开全文）+ pending 时第五行紧凑确认卡。
 */

import { useState } from 'react';
import type { DiscussionDepth, DiscussionRail, PendingFrameChange } from '../../../../../../../../shared/ide/discussionSettings';
import { UNLOCKED_ROOT_QUESTION } from '../../../../../../../../shared/ide/discussionSettings';
import { useI18n } from '../../i18n';
import { PendingCard } from './PendingCard';

/** 焦点省略上限（字） */
const FOCUS_MAX_CHARS = 120;

/** Rail 展开行定义 */
interface RailRow {
  /** 行键 */
  key: string;
  /** 标签文案键 */
  labelKey: string;
  /** 取值函数 */
  value: string;
}

/** Rail 条入参 */
interface RailBarProps {
  /** Rail 状态 */
  rail: DiscussionRail | null;
  /** 当前深度（芯片展示） */
  depth: DiscussionDepth;
  /** 生效模型名（只读芯片） */
  modelLabel: string;
  /** Pending 变更（pending 态显示呼吸点 + 第五行确认卡） */
  pending: PendingFrameChange | null;
  /** 确认根问题变更 */
  onConfirmPending: (changeId: string, accept: boolean) => void;
}

/** RailBar 组件 */
export function RailBar({ rail, depth, modelLabel, pending, onConfirmPending }: RailBarProps) {
  const { t } = useI18n();
  /** 展开态 */
  const [expanded, setExpanded] = useState(false);
  /** 单行全文展开键表 */
  const [openRows, setOpenRows] = useState<Record<string, boolean>>({});

  /** 焦点文本（≤120 字省略；空时用占位提示） */
  const rawFocus = rail?.focus ?? '';
  const focusText = rawFocus.length > FOCUS_MAX_CHARS ? `${rawFocus.slice(0, FOCUS_MAX_CHARS)}…` : rawFocus;

  /** 四行定义（根问题未锁定时给引导占位） */
  const rows: RailRow[] = [
    {
      key: 'rootQuestion',
      labelKey: 'vc.railRoot',
      value: rail?.rootQuestion && rail.rootQuestion !== UNLOCKED_ROOT_QUESTION ? rail.rootQuestion : t('vc.rootUnlocked'),
    },
    { key: 'you', labelKey: 'vc.railYou', value: rail?.you ?? '' },
    { key: 'understanding', labelKey: 'vc.railUnderstanding', value: rail?.understanding ?? '' },
    { key: 'advice', labelKey: 'vc.railAdvice', value: rail?.advice ?? '' },
  ];

  /** 切换单行全文展开 */
  const toggleRow = (key: string): void => {
    setOpenRows((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  /** pending 待确认 */
  const hasPending = pending?.status === 'pending';
  return (
    <div className="ref-vc-rail">
      <button type="button" className="ref-vc-rail-row" onClick={() => setExpanded((v) => !v)}>
        {hasPending && <span className="ref-vc-rail-dot" aria-hidden="true" />}
        <span className="ref-vc-rail-focus">
          <span className="ref-vc-rail-fp">{t('vc.focus')} · </span>
          {focusText.length > 0 ? focusText : t('vc.railEmptyFocus')}
        </span>
        <span className="ref-vc-rail-chip">{t('vc.depthChip', { depth })}</span>
        {modelLabel.length > 0 && <span className="ref-vc-rail-chip ref-vc-rail-chip--model">{modelLabel}</span>}
        <span
          className={`ref-vc-rail-chip ref-vc-rail-chip--persist${rail?.persisted ? '' : ' is-warn'}`}
          title={rail?.persisted ? t('vc.persisted') : t('vc.persistFailed')}
        >
          {rail?.persisted ? '✓' : '⚠'}
        </span>
        <span className="ref-vc-rail-chev" aria-hidden="true">▾</span>
      </button>
      {expanded && (
        <div className="ref-vc-rail-rows">
          {hasPending && pending && <PendingCard pending={pending} onConfirm={onConfirmPending} compact />}
          {rows.map((row) => (
            <button
              key={row.key}
              type="button"
              className={`ref-vc-rail-line${openRows[row.key] ? ' is-open' : ''}`}
              onClick={() => toggleRow(row.key)}
            >
              <span className="ref-vc-rail-k">{t(row.labelKey)}</span>
              <span className="ref-vc-rail-v">{row.value}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
