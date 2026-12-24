/**
 * 归档会话检索弹窗
 *
 * 口径：
 * - 走 nodeServer 归档检索 RPC，覆盖标题与转录命中；
 * - 展示加载、空态、错误与命中片段，点击命中跳转对应会话；
 * - 索引未追平时给出提示，不阻塞已有结果。
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import type { KeyboardEvent } from 'react';
import { Input } from 'antd';
import type { InputRef } from 'antd';

import { useI18n } from '../../../../../../agent-chat/src/i18n';
import { useArchiveSearch, type ArchiveSearchOutput } from '../../apis/archiveSearch';
import type { ArchiveSearchHit } from '../../../../../../agent-chat/src/types/sessionPackRpcTypes';
import { getYunaRootPopupContainer } from '../../../../../../agent-chat/src/utils/yunaPopupContainer';
import { shouldIgnoreComposerKeyForIme } from '../../../../../../agent-chat/src/utils/composerImeGuard';
import { ThemeModal } from '../../../../../../agent-chat/src/components/settings/codeCli/dialogs/configEdit.styles';
import { ArchiveSearchResultList } from './ArchiveSearchResultList';

/** 弹窗属性 */
interface Props {
  /** 是否打开 */
  open: boolean;
  /** 关闭 */
  onClose: () => void;
  /** 跳转到命中会话（跨工作区时带工作区键） */
  onSelectThread: (threadId: string, workspaceKey: string) => void;
}

/** 归档会话检索弹窗 */
export function ArchiveSearchModal({ open, onClose, onSelectThread }: Props) {
  const { t } = useI18n();
  const { run } = useArchiveSearch();
  /** 搜索输入框引用 */
  const inputRef = useRef<InputRef>(null);

  /** 检索词 */
  const [query, setQuery] = useState('');
  /** 请求进行中 */
  const [busy, setBusy] = useState(false);
  /** 错误文案 */
  const [error, setError] = useState('');
  /** 检索结果（null 表示尚未检索） */
  const [result, setResult] = useState<ArchiveSearchOutput | null>(null);

  /** 每次打开重置为初始态 */
  useEffect(() => {
    if (!open) {
      return;
    }
    setQuery('');
    setBusy(false);
    setError('');
    setResult(null);
    /** 打开后把焦点落到搜索框，键盘用户可直接输入 */
    const frame = window.requestAnimationFrame(() => {
      inputRef.current?.focus();
    });
    return () => window.cancelAnimationFrame(frame);
  }, [open]);

  /** 执行检索 */
  const handleSearch = useCallback(async () => {
    const keyword = query.trim();
    if (!keyword) {
      setResult(null);
      setError('');
      return;
    }
    setBusy(true);
    setError('');
    try {
      const output = await run({ query: keyword });
      setResult(output);
    } catch (err) {
      setError(err instanceof Error ? err.message : t('archiveSearch.failed'));
      setResult(null);
    } finally {
      setBusy(false);
    }
  }, [query, run, t]);

  /** 跳转到命中会话并关闭弹窗 */
  const handleSelect = useCallback(
    (hit: ArchiveSearchHit) => {
      onSelectThread(hit.threadId, hit.workspaceKey);
      onClose();
    },
    [onClose, onSelectThread],
  );

  /** 弹窗内按 Esc 关闭，保证焦点在输入框时也可退出 */
  const handleKeyDown = useCallback(
    (event: KeyboardEvent<HTMLDivElement>) => {
      // info 输入法组合期间 Esc 用于取消候选，不关闭弹窗
      if (shouldIgnoreComposerKeyForIme(event)) {
        return;
      }
      if (event.key === 'Escape') {
        event.stopPropagation();
        onClose();
      }
    },
    [onClose],
  );

  /** 回车检索：组合输入确认候选词时不触发检索 */
  const handlePressEnter = useCallback(
    (event: KeyboardEvent<HTMLInputElement>) => {
      if (shouldIgnoreComposerKeyForIme(event)) {
        return;
      }
      void handleSearch();
    },
    [handleSearch],
  );

  /** 结果区内容 */
  const renderBody = () => {
    if (error) {
      return (
        <p className="ref-archive-search-error" role="alert">
          {error}
        </p>
      );
    }
    if (busy) {
      return (
        <div className="ref-archive-search-loading" role="status" aria-live="polite">
          <span className="ref-archive-search-spinner" aria-hidden />
          <span>{t('archiveSearch.searching')}</span>
        </div>
      );
    }
    if (!result) {
      return (
        <p className="ref-archive-search-idle" role="status">
          {t('archiveSearch.idle')}
        </p>
      );
    }
    if (result.records.length === 0) {
      return (
        <p className="ref-archive-search-empty" role="status">
          {t('archiveSearch.empty')}
        </p>
      );
    }
    return (
      <>
        {!result.caughtUp ? (
          <p className="ref-archive-search-notice" role="status">
            {t('archiveSearch.caughtUpPending')}
          </p>
        ) : null}
        <ArchiveSearchResultList
          t={t}
          records={result.records}
          listLabel={t('archiveSearch.results')}
          onSelect={handleSelect}
        />
      </>
    );
  };

  return (
    <ThemeModal
      open={open}
      title={t('archiveSearch.title')}
      onCancel={onClose}
      onOk={() => void handleSearch()}
      okText={t('archiveSearch.search')}
      cancelText={t('common.cancel')}
      okButtonProps={{ autoInsertSpace: false, disabled: !query.trim() }}
      cancelButtonProps={{ autoInsertSpace: false }}
      confirmLoading={busy}
      width={640}
      getContainer={getYunaRootPopupContainer}
    >
      <div className="ref-archive-search" onKeyDown={handleKeyDown}>
        <Input
          ref={inputRef}
          allowClear
          value={query}
          disabled={busy}
          placeholder={t('archiveSearch.placeholder')}
          aria-label={t('archiveSearch.placeholder')}
          onChange={(event) => setQuery(event.target.value)}
          onPressEnter={handlePressEnter}
        />
        <div
          className="ref-archive-search-body"
          role="region"
          aria-busy={busy}
          aria-label={t('archiveSearch.results')}
        >
          {renderBody()}
        </div>
      </div>
    </ThemeModal>
  );
}
