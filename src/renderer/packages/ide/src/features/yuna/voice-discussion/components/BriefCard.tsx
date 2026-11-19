/**
 * 主对话流 Brief 卡：分节折叠（下一步行动默认展开）+ checkbox 条目 + 溯源徽标 +
 * 复制全文 + 查看会议记录（fs:readFile 兜底 Modal 展示）+ 确认注入（onSendText，
 * Loading 强制）+ 继续讨论回调；注入成功转已注入终态并收起动作区。
 */

import { useCallback, useMemo, useState } from 'react';
import { Checkbox } from 'antd';
import type { DesignBrief } from '../../../../../../../../shared/ide/discussionSettings';
import { EditorThemeModal } from '../../components/common/editorThemeModal.styles';
import { useI18n } from '../../i18n';
import {
  extractDurationFromMeta,
  isCheckboxLine,
  NEXT_STEP_SECTION_INDEX,
  parseCheckboxLine,
  splitBriefSections,
} from '../utils/briefCardHelper';

/** Brief 卡入参 */
export interface BriefCardProps {
  /** 收敛产物 Brief */
  brief: DesignBrief;
  /** 注入发送入口（ComposerActionsContext.onSendText；缺省时确认按钮不渲染） */
  onSendText?: (text: string) => void | Promise<void>;
  /** 继续讨论（重开 VoiceDiscussionModal） */
  onContinue: () => void;
}

/** 会话记录相对路径拼接（checkpointPath 为目录相对路径，逐字稿固定 discussion.md） */
function transcriptRelPath(brief: DesignBrief): string {
  const dir = brief.checkpointPath || ['.yuna', 'discussions', brief.sessionId].join('/');
  return `${dir.replace(/\/+$/, '')}/discussion.md`;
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

/** Brief 卡组件 */
export function BriefCard({ brief, onSendText, onContinue }: BriefCardProps) {
  const { t } = useI18n();
  /** 分节展开键表（初始仅「下一步行动」展开） */
  const [expandedMap, setExpandedMap] = useState<Record<number, boolean>>({});
  /** checkbox 本地勾选态（键为条目行原文） */
  const [checkedMap, setCheckedMap] = useState<Record<string, boolean>>({});
  /** 注入进行中（按钮 loading + 防重复提交） */
  const [injecting, setInjecting] = useState(false);
  /** 注入成功终态（动作区收起 + 已注入徽标） */
  const [injected, setInjected] = useState(brief.injected);
  /** 注入失败提示 */
  const [injectError, setInjectError] = useState<string | null>(null);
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

  /** 节正文渲染（下一步行动渲染 checkbox，其余按行渲染文本） */
  const renderSectionBody = useCallback(
    (sectionIndex: number, body: string) => {
      const lines = parseBodyLines(body);
      return (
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
            <div className="ref-vb-body-text">{t('vc.briefTranscriptEmpty')}</div>
          ) : null}
        </div>
      );
    },
    [checkedMap, t, toggleCheckbox],
  );

  return (
    <div className="ref-vb-card">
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
              {expanded ? renderSectionBody(section.index, section.body) : null}
            </section>
          );
        })}
      </div>
      {metaEntries.length > 0 ? (
        <div className="ref-vb-meta">
          {metaEntries.map((entry) => (
            <span key={entry.key} className="ref-vb-meta-row">
              {entry.key}：{entry.value}
            </span>
          ))}
        </div>
      ) : null}
      {!injected ? (
        <div className="ref-vb-actions">
          <button type="button" className="ref-vb-action" title={t('vc.briefOpenTranscript')} onClick={handleOpenTranscript}>
            📄 {t('vc.briefOpenTranscript')}
          </button>
          {onSendText ? (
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
          <button type="button" className="ref-vb-link" onClick={onContinue}>
            {t('vc.briefContinue')}
          </button>
        </div>
      ) : null}
      {injectError ? (
        <div className="ref-vb-error" role="alert">
          {injectError}
        </div>
      ) : null}
      <EditorThemeModal
        open={transcriptOpen}
        title={t('vc.briefTranscriptTitle')}
        footer={null}
        onCancel={() => setTranscriptOpen(false)}
        width={720}
      >
        <div className="ref-vb-transcript">
          {transcriptLoading ? (
            <div className="ref-inline-spinner" aria-hidden="true" />
          ) : transcriptText ? (
            <pre className="ref-vb-transcript-pre">{transcriptText}</pre>
          ) : (
            <div className="ref-vb-transcript-empty">{t('vc.briefTranscriptEmpty')}</div>
          )}
        </div>
      </EditorThemeModal>
    </div>
  );
}
