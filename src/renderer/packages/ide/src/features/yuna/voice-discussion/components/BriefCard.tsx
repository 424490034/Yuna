/**
 * 主对话流 Brief 卡：分节折叠（下一步行动默认展开）+ checkbox 条目 + 溯源徽标 +
 * 复制全文 + 查看会议记录（fs:readFile 兜底 Modal 展示）+ 确认注入（onSendText，
 * Loading 强制）+ 继续讨论回调；注入成功转已注入终态并收起动作区。
 */

import { useCallback, useMemo, useState } from 'react';
import { Checkbox, Modal } from 'antd';
import type { DesignBrief } from '../../../../../../../../shared/ide/discussionSettings';
import { useI18n } from '../../i18n';
import { getYunaRootPopupContainer } from '../../utils/yunaPopupContainer';
import {
  extractDurationFromMeta,
  isCheckboxLine,
  NEXT_STEP_SECTION_INDEX,
  parseCheckboxLine,
  splitBriefSections,
} from '../utils/briefCardHelper';
import { BriefTranscriptModal, transcriptRelPath } from './BriefTranscriptModal';

/** Brief 卡入参 */
export interface BriefCardProps {
  /** 收敛产物 Brief */
  brief: DesignBrief;
  /** 注入发送入口（ComposerActionsContext.onSendText；缺省时确认按钮不渲染） */
  onSendText?: (text: string) => void | Promise<void>;
  /** 继续讨论（重开 VoiceDiscussionModal） */
  onContinue: () => void;
  /** 移除讨论（删除卡片/会话/检查点，返回是否成功） */
  onRemove?: () => void | Promise<boolean>;
}

/** 节正文行渲染模型（checkbox 条目 / 普通行） */
type BodyLine = { kind: 'checkbox'; label: string; checked: boolean; line: string } | { kind: 'text'; text: string };

/** 正文行解析：checkbox 行与普通行分离 */
function parseBodyLines(body: string): BodyLine[] {
  return body
    .split('\n')
    .filter((line) => line.trim() !== '')
    .map((line) => {
      if (isCheckboxLine(line)) {
        const item = parseCheckboxLine(line);
        if (item) {
          return { kind: 'checkbox' as const, label: item.label, checked: item.checked, line };
        }
      }
      return { kind: 'text' as const, text: line.replace(/^[-*]\s+/, '').replace(/^\d+[.、]\s*/, '') };
    });
}

/** 确认框挂载容器：优先 IDE #root，测试环境回退 body */
function resolveConfirmContainer(): HTMLElement {
  try {
    return getYunaRootPopupContainer();
  } catch {
    return document.body;
  }
}

/** Brief 卡组件 */
export function BriefCard({ brief, onSendText, onContinue, onRemove }: BriefCardProps) {
  const { t } = useI18n();
  /** 分节展开键表（初始仅「下一步行动」展开） */
  const [expandedMap, setExpandedMap] = useState<Record<number, boolean>>({});
  /** checkbox 本地勾选态（键为条目行原文） */
  const [checkedMap, setCheckedMap] = useState<Record<string, boolean>>({});
  /** 注入进行中（按钮 loading + 防重复提交） */
  const [injecting, setInjecting] = useState(false);
  /** 注入成功终态（动作区收起 + 已注入徽标） */
  const [injected, setInjected] = useState(brief.injected);
  /** 整卡收起态（默认展开；收起后压缩为单行摘要） */
  const [collapsed, setCollapsed] = useState(false);
  /** 注入失败提示 */
  const [injectError, setInjectError] = useState<string | null>(null);
  /** 移除请求进行中 */
  const [removing, setRemoving] = useState(false);
  /** 移除失败提示 */
  const [removeError, setRemoveError] = useState<string | null>(null);
  /** 会议记录 Modal 开合 */
  const [transcriptOpen, setTranscriptOpen] = useState(false);
  /** 会议记录全文（读取中为 null） */
  const [transcriptText, setTranscriptText] = useState<string | null>(null);
  /** 会议记录读取中 */
  const [transcriptLoading, setTranscriptLoading] = useState(false);

  // info 分节解析（元数据节拆出）：sections 1-8 + metaEntries
  const { sections, metaEntries } = useMemo(() => splitBriefSections(brief.markdown), [brief.markdown]);
  /** 元数据时长（胶囊展示；缺失不显示时间） */
  const duration = useMemo(() => extractDurationFromMeta(metaEntries), [metaEntries]);

  /** 节展开切换 */
  const toggleSection = useCallback((index: number): void => {
    setExpandedMap((prev) => ({ ...prev, [index]: !prev[index] }));
  }, []);

  /** 整卡收起/展开切换 */
  const toggleCollapsed = useCallback((): void => {
    setCollapsed((prev) => !prev);
  }, []);

  /** checkbox 勾选（本地 state） */
  const toggleCheckbox = useCallback((line: string, next: boolean): void => {
    setCheckedMap((prev) => ({ ...prev, [line]: next }));
  }, []);

  /** 复制全文 */
  const handleCopy = useCallback((): void => {
    void navigator.clipboard.writeText(brief.markdown).catch(() => undefined);
  }, [brief.markdown]);

  /** 查看会议记录：fs:readFile 读逐字稿，失败兜底空文案（Modal 内嵌只读展示） */
  const handleOpenTranscript = useCallback((): void => {
    setTranscriptOpen(true);
    if (transcriptText !== null || transcriptLoading) {
      return;
    }
    setTranscriptLoading(true);
    const shell = window.yunaShell;
    if (!shell) {
      setTranscriptText(null);
      setTranscriptLoading(false);
      return;
    }
    void shell
      .invoke('fs:readFile', transcriptRelPath(brief), { rootKey: 'main' })
      .then((raw) => {
        const r = raw as { ok?: boolean; content?: string };
        setTranscriptText(r?.ok && typeof r.content === 'string' ? r.content : null);
      })
      .catch(() => setTranscriptText(null))
      .finally(() => setTranscriptLoading(false));
  }, [brief, transcriptLoading, transcriptText]);

  /** 确认注入：[Design Brief] 前缀单条消息经 onSendText 进主对话流；成功转终态 */
  const handleInject = useCallback((): void => {
    if (!onSendText || injecting || injected) {
      return;
    }
    setInjecting(true);
    setInjectError(null);
    void Promise.resolve(onSendText(`[Design Brief]\n\n${brief.markdown}`))
      .then(() => setInjected(true))
      .catch(() => setInjectError(t('vc.briefInjectFailed')))
      .finally(() => setInjecting(false));
  }, [brief.markdown, injected, injecting, onSendText, t]);

  /** 移除讨论：二次确认后删除卡片/会话/检查点，失败保留卡片并提示 */
  const handleRemove = useCallback((): void => {
    if (!onRemove || removing) {
      return;
    }
    setRemoveError(null);
    Modal.confirm({
      title: t('vc.briefRemoveTitle'),
      content: t('vc.briefRemoveContent'),
      okText: t('vc.briefRemoveOk'),
      cancelText: t('vc.briefRemoveCancel'),
      okButtonProps: { danger: true },
      centered: true,
      getContainer: resolveConfirmContainer,
      onOk: async () => {
        setRemoving(true);
        let ok = false;
        try {
          ok = (await onRemove()) === true;
        } catch {
          ok = false;
        }
        setRemoving(false);
        if (!ok) {
          setRemoveError(t('vc.briefRemoveFailed'));
          // info 失败时保持确认框，便于用户直接重试或取消
          throw new Error('remove-discussion-failed');
        }
      },
    });
  }, [onRemove, removing, t]);

  /** 节正文渲染（下一步行动渲染 checkbox，其余按行渲染文本） */
  const renderSectionBody = useCallback(
    (sectionIndex: number, body: string) => {
      const lines = parseBodyLines(body);
      return (
        <div className={`ref-vb-section-body${expandedMap[sectionIndex] ?? sectionIndex === NEXT_STEP_SECTION_INDEX ? ' is-open' : ''}`}>
          <div className="ref-vb-section-body-inner">
            <div className="ref-vb-body">
              {lines.map((line) =>
                line.kind === 'checkbox' ? (
                  <Checkbox
                    key={line.line}
                    checked={checkedMap[line.line] ?? line.checked}
                    onChange={(e) => toggleCheckbox(line.line, e.target.checked)}
                  >
                    <span className="ref-vb-body-text">{line.label}</span>
                  </Checkbox>
                ) : (
                  <div key={line.text} className="ref-vb-body-text">
                    {line.text}
                  </div>
                ),
              )}
              {sectionIndex === NEXT_STEP_SECTION_INDEX && lines.length === 0 ? (
                <div className="ref-vb-body-text">{t('vc.briefSectionEmpty')}</div>
              ) : null}
            </div>
          </div>
        </div>
      );
    },
    [checkedMap, expandedMap, t, toggleCheckbox],
  );

  // info 收起态：整卡压缩为单行摘要（标题 + 结束状态 + 时长 + 展开按钮）
  if (collapsed) {
    return (
      <div className="ref-vb-card ref-vb-card--collapsed" data-collapsed="true">
        <span className="ref-vb-card-topline" aria-hidden="true" />
        <div className="ref-vb-collapsed-row">
          <span className="ref-vb-title">{t('vc.briefTitle')}</span>
          <span className="ref-vb-collapsed-sep" aria-hidden="true">
            ·
          </span>
          <span className="ref-vb-collapsed-status">{t('vc.briefEnded')}</span>
          {duration ? (
            <>
              <span className="ref-vb-collapsed-sep" aria-hidden="true">
                ·
              </span>
              <span className="ref-vb-collapsed-time">{duration}</span>
            </>
          ) : null}
          <button
            type="button"
            className="ref-vb-collapse-btn"
            title={t('vc.briefExpand')}
            aria-label={t('vc.briefExpand')}
            onClick={toggleCollapsed}
          >
            ▾
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="ref-vb-card">
      <span className="ref-vb-card-topline" aria-hidden="true" />
      {duration ? (
        <div className="ref-vb-ended-pill" data-role="brief-ended-pill">
          <span className="ref-vb-ended-text">{t('vc.briefEnded')}</span>
          <span className="ref-vb-ended-time">{duration}</span>
        </div>
      ) : null}
      <div className="ref-vb-head">
        <span className="ref-vb-title">{t('vc.briefTitle')}</span>
        {brief.changeCount > 0 && !injected ? (
          <span className="ref-vb-change-badge">
            {t('vc.briefChangeBadge', { count: brief.changeCount })}
            <span className="ref-vb-change-confirmed">{t('vc.briefChangeConfirmed')}</span>
          </span>
        ) : null}
        {injected ? <span className="ref-vb-injected-badge">✓ {t('vc.briefInjected')}</span> : null}
        <button
          type="button"
          className="ref-vb-collapse-btn"
          title={t('vc.briefCollapse')}
          aria-label={t('vc.briefCollapse')}
          onClick={toggleCollapsed}
        >
          ▴
        </button>
        <button
          type="button"
          className="ref-vb-copy-btn"
          title={t('vc.briefCopy')}
          aria-label={t('vc.briefCopy')}
          onClick={handleCopy}
        >
          📄
        </button>
      </div>
      <div className="ref-vb-sections">
        {sections.map((section) => {
          const expanded = expandedMap[section.index] ?? section.index === NEXT_STEP_SECTION_INDEX;
          return (
            <section key={section.index} className="ref-vb-section">
              <button
                type="button"
                className="ref-vb-section-head"
                aria-expanded={expanded}
                onClick={() => toggleSection(section.index)}
              >
                <span className="ref-vb-section-title">{section.title}</span>
                <span className="ref-vb-section-count">{section.itemCount}</span>
                <span className={`ref-vb-section-chev${expanded ? ' is-open' : ''}`} aria-hidden="true">
                  ›
                </span>
              </button>
              {renderSectionBody(section.index, section.body)}
            </section>
          );
        })}
      </div>
      {metaEntries.length > 0 ? (
        <div className="ref-vb-meta">
          {metaEntries.map((entry, i) => (
            <span key={entry.key} className="ref-vb-meta-row">
              {i > 0 ? (
                <span className="ref-vb-meta-dot" aria-hidden="true">
                  ·
                </span>
              ) : null}
              <span className="ref-vb-meta-key">{entry.key}</span>
              <span className="ref-vb-meta-value">{entry.value}</span>
            </span>
          ))}
        </div>
      ) : null}
      {!injected || onRemove ? (
        <div className="ref-vb-actions">
          {!injected ? (
            <button type="button" className="ref-vb-action" title={t('vc.briefOpenTranscript')} onClick={handleOpenTranscript}>
              📄 {t('vc.briefOpenTranscript')}
            </button>
          ) : null}
          {!injected && onSendText ? (
            <button
              type="button"
              className="ref-vb-action ref-vb-action--primary"
              disabled={injecting}
              aria-busy={injecting}
              onClick={handleInject}
            >
              {injecting && <span className="ref-inline-spinner" aria-hidden="true" />}✓ {t('vc.briefConfirmInject')}
            </button>
          ) : null}
          {onRemove ? (
            <button
              type="button"
              className="ref-vb-link ref-vb-link--remove"
              disabled={removing}
              aria-busy={removing}
              onClick={handleRemove}
            >
              {removing && <span className="ref-inline-spinner" aria-hidden="true" />}
              {t('vc.briefRemove')}
            </button>
          ) : null}
          {!injected ? (
            <button type="button" className="ref-vb-link ref-vb-link--continue" onClick={onContinue}>
              {t('vc.briefContinue')}
            </button>
          ) : null}
        </div>
      ) : null}
      {removeError ? (
        <div className="ref-vb-error" role="alert">
          {removeError}
        </div>
      ) : null}
      {injectError ? (
        <div className="ref-vb-error" role="alert">
          {injectError}
        </div>
      ) : null}
      <BriefTranscriptModal
        open={transcriptOpen}
        onClose={() => setTranscriptOpen(false)}
        text={transcriptText}
        loading={transcriptLoading}
        emptyText={t('vc.briefTranscriptEmpty')}
      />
    </div>
  );
}
