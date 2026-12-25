/**
 * 会话包与外部会话设置面板
 *
 * 口径：
 * - 导出/导入会话包走同一 RPC，用户可在设置页完成跨机迁移；
 * - 外部 Claude/Codex 会话只读列举，按需导入为本地新线程；
 * - 所有请求按钮在请求期间进入 loading，失败给出可读原因。
 */

import { useCallback, useMemo, useState } from 'react';
import { Button } from 'antd';

import { useI18n } from '../../../i18n';
import { useSessionPackRpc } from '../../../apis/sessionPack';
import type { SessionPackRpcResult } from '../../../types/sessionPackRpcTypes';
import { SettingsSessionTransferForeignCard } from './SettingsSessionTransferForeignCard';

/** 面板属性 */
interface Props {
  /** 当前会话线程 id */
  threadId?: string | null;
  /** 当前会话标题 */
  threadTitle?: string | null;
  /** 当前工作区根路径 */
  workspaceRoot?: string | null;
  /** 平台壳通道（缺省回落浏览器 mock；测试可注入桩） */
  shell?: { invoke: (channel: string, ...args: unknown[]) => Promise<unknown> } | null;
}

/** 读取响应错误文案 */
function responseError(result: SessionPackRpcResult | undefined, fallback: string): string {
  if (!result) {
    return fallback;
  }
  return result.error || result.code || fallback;
}

/** 会话包与外部会话设置面板 */
export function SettingsSessionTransferPanel({ threadId, threadTitle, workspaceRoot, shell }: Props) {
  const { t } = useI18n();
  const [, request] = useSessionPackRpc();
  // info 平台壳（恢复动作走 chat RPC 的 threads:recoverFromDisk 通道）
  const shellRef = useMemo(
    () => shell ?? (typeof window !== 'undefined' ? window.yunaShell ?? null : null),
    [shell],
  );

  // info 导出字段默认带出当前会话身份
  const [exportThreadId, setExportThreadId] = useState(threadId ?? '');
  const [exportWorkspaceKey, setExportWorkspaceKey] = useState(workspaceRoot ?? '');
  const [exportTitle, setExportTitle] = useState(threadTitle ?? '');
  const [exportFormat, setExportFormat] = useState<'tar' | 'ypack'>('tar');
  const [exportFileName, setExportFileName] = useState('');
  const [exportBusy, setExportBusy] = useState(false);
  const [exportError, setExportError] = useState('');
  const [exportSummary, setExportSummary] = useState('');

  // info 导入字段
  const [importFileName, setImportFileName] = useState('');
  const [importBusy, setImportBusy] = useState(false);
  const [importError, setImportError] = useState('');
  const [importSummary, setImportSummary] = useState('');
  // info 磁盘恢复状态
  const [recoverBusy, setRecoverBusy] = useState(false);
  const [recoverError, setRecoverError] = useState('');
  const [recoverSummary, setRecoverSummary] = useState('');

  /** 当前工作区键（优先输入框，回退工作区根） */
  const workspaceKey = useMemo(
    () => exportWorkspaceKey.trim() || workspaceRoot || '',
    [exportWorkspaceKey, workspaceRoot],
  );

  /** 导出会话包 */
  const handleExport = useCallback(async () => {
    const exportId = exportThreadId.trim();
    const title = exportTitle.trim();
    if (!exportId || !title || !workspaceKey) {
      setExportError(t('settings.sessionTransfer.exportMissing'));
      return;
    }
    setExportBusy(true);
    setExportError('');
    setExportSummary('');
    try {
      const response = await request({
        data: {
          action: 'export',
          threadId: exportId,
          workspaceKey,
          title,
          createdAt: Date.now(),
          format: exportFormat,
          ...(exportFileName.trim() ? { fileName: exportFileName.trim() } : {}),
        },
      });
      const result = response?.data;
      if (!result?.ok) {
        setExportError(responseError(result, t('settings.sessionTransfer.exportFailed')));
        return;
      }
      setExportSummary(
        t('settings.sessionTransfer.exportDone', { path: result.path ?? '' }),
      );
    } catch (error) {
      setExportError(error instanceof Error ? error.message : String(error));
    } finally {
      setExportBusy(false);
    }
  }, [exportFileName, exportFormat, exportThreadId, exportTitle, request, t, workspaceKey]);

  /** 导入会话包（携带工作区键，tar 与 .ypack 均还原到本地会话） */
  const handleImport = useCallback(async () => {
    const fileName = importFileName.trim();
    if (!fileName) {
      setImportError(t('settings.sessionTransfer.importMissing'));
      return;
    }
    if (!workspaceKey) {
      setImportError(t('settings.sessionTransfer.importWorkspaceMissing'));
      return;
    }
    setImportBusy(true);
    setImportError('');
    setImportSummary('');
    try {
      const response = await request({
        data: { action: 'import', fileName, workspaceKey },
      });
      const result = response?.data;
      if (!result?.ok) {
        setImportError(responseError(result, t('settings.sessionTransfer.importFailed')));
        return;
      }
      const bytes = result.payloadBytes ?? 0;
      const warnings = result.warnings?.length ?? 0;
      setImportSummary(
        result.threadId
          ? t('settings.sessionTransfer.importRestored', {
              thread: result.threadId,
              bytes,
              warnings,
            })
          : t('settings.sessionTransfer.importDone', { bytes, warnings }),
      );
    } catch (error) {
      setImportError(error instanceof Error ? error.message : String(error));
    } finally {
      setImportBusy(false);
    }
  }, [importFileName, request, t, workspaceKey]);

  /** 从磁盘 JSONL 恢复丢失的线程注册表（历史会话登记回侧栏） */
  const handleRecover = useCallback(async () => {
    if (!shellRef) {
      setRecoverError(t('settings.sessionTransfer.recoverNoShell'));
      return;
    }
    setRecoverBusy(true);
    setRecoverError('');
    setRecoverSummary('');
    try {
      const result = (await shellRef.invoke('threads:recoverFromDisk')) as {
        ok?: boolean;
        error?: string;
        recoveredCount?: number;
      };
      if (!result?.ok) {
        setRecoverError(result?.error || t('settings.sessionTransfer.recoverFailed'));
        return;
      }
      setRecoverSummary(
        t('settings.sessionTransfer.recoverDone', { count: result.recoveredCount ?? 0 }),
      );
    } catch (error) {
      setRecoverError(error instanceof Error ? error.message : String(error));
    } finally {
      setRecoverBusy(false);
    }
  }, [shellRef, t]);

  return (
    <div className="ref-settings-panel ref-settings-panel--session-transfer" data-testid="settings-session-transfer-panel">
      <section className="ref-settings-section">
        <div className="ref-settings-agent-card">
          <div className="ref-settings-agent-card-title">{t('settings.sessionTransfer.title')}</div>
          <p className="ref-settings-agent-card-desc">
            {t('settings.sessionTransfer.desc')}
          </p>
          <div className="ref-settings-session-transfer-fields">
            <label className="ref-settings-field">
              <span>{t('settings.sessionTransfer.threadId')}</span>
              <input
                type="text"
                value={exportThreadId}
                onChange={(event) => setExportThreadId(event.target.value)}
                placeholder={t('settings.sessionTransfer.threadIdHint')}
              />
            </label>
            <label className="ref-settings-field">
              <span>{t('settings.sessionTransfer.workspaceKey')}</span>
              <input
                type="text"
                value={exportWorkspaceKey}
                onChange={(event) => setExportWorkspaceKey(event.target.value)}
                placeholder={t('settings.sessionTransfer.workspaceKeyHint')}
              />
            </label>
            <label className="ref-settings-field">
              <span>{t('settings.sessionTransfer.titleLabel')}</span>
              <input
                type="text"
                value={exportTitle}
                onChange={(event) => setExportTitle(event.target.value)}
              />
            </label>
            <label className="ref-settings-field">
              <span>{t('settings.sessionTransfer.format')}</span>
              <select
                className="ref-settings-native-select"
                value={exportFormat}
                onChange={(event) => setExportFormat(event.target.value as 'tar' | 'ypack')}
              >
                <option value="tar">{t('settings.sessionTransfer.formatTar')}</option>
                <option value="ypack">{t('settings.sessionTransfer.formatPack')}</option>
              </select>
            </label>
            <label className="ref-settings-field">
              <span>{t('settings.sessionTransfer.fileName')}</span>
              <input
                type="text"
                value={exportFileName}
                onChange={(event) => setExportFileName(event.target.value)}
                placeholder={t('settings.sessionTransfer.fileNameHint')}
              />
            </label>
          </div>
          {exportError ? (
            <p className="ref-settings-session-transfer-error" role="alert">
              {exportError}
            </p>
          ) : null}
          {exportSummary ? (
            <p className="ref-settings-session-transfer-summary" role="status">
              {exportSummary}
            </p>
          ) : null}
          <Button loading={exportBusy} onClick={() => void handleExport()}>
            {t('settings.sessionTransfer.export')}
          </Button>
        </div>

        <div className="ref-settings-agent-card">
          <div className="ref-settings-agent-card-title">{t('settings.sessionTransfer.importTitle')}</div>
          <p className="ref-settings-agent-card-desc">{t('settings.sessionTransfer.importDesc')}</p>
          <label className="ref-settings-field">
            <span>{t('settings.sessionTransfer.importFileName')}</span>
            <input
              type="text"
              value={importFileName}
              onChange={(event) => setImportFileName(event.target.value)}
              placeholder={t('settings.sessionTransfer.importFileNameHint')}
            />
          </label>
          {importError ? (
            <p className="ref-settings-session-transfer-error" role="alert">
              {importError}
            </p>
          ) : null}
          {importSummary ? (
            <p className="ref-settings-session-transfer-summary">{importSummary}</p>
          ) : null}
          <Button loading={importBusy} onClick={() => void handleImport()}>
            {t('settings.sessionTransfer.import')}
          </Button>
        </div>

        <SettingsSessionTransferForeignCard workspaceKey={workspaceKey} />

        <div className="ref-settings-agent-card">
          <div className="ref-settings-agent-card-title">{t('settings.sessionTransfer.recoverTitle')}</div>
          <p className="ref-settings-agent-card-desc">{t('settings.sessionTransfer.recoverDesc')}</p>
          {recoverError ? (
            <p className="ref-settings-session-transfer-error" role="alert">
              {recoverError}
            </p>
          ) : null}
          {recoverSummary ? (
            <p className="ref-settings-session-transfer-summary" role="status">
              {recoverSummary}
            </p>
          ) : null}
          <Button loading={recoverBusy} onClick={() => void handleRecover()}>
            {t('settings.sessionTransfer.recover')}
          </Button>
        </div>
      </section>
    </div>
  );
}
