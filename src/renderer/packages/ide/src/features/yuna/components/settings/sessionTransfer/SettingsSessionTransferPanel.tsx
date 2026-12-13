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
import type {
  SessionPackForeignSession,
  SessionPackForeignSource,
  SessionPackRpcResult,
} from '../../../types/sessionPackRpcTypes';

/** 面板属性 */
interface Props {
  /** 当前会话线程 id */
  threadId?: string | null;
  /** 当前会话标题 */
  threadTitle?: string | null;
  /** 当前工作区根路径 */
  workspaceRoot?: string | null;
}

/** 读取响应错误文案 */
function responseError(result: SessionPackRpcResult | undefined, fallback: string): string {
  if (!result) {
    return fallback;
  }
  return result.error || result.code || fallback;
}

/** 会话包与外部会话设置面板 */
export function SettingsSessionTransferPanel({ threadId, threadTitle, workspaceRoot }: Props) {
  const { t } = useI18n();
  const [, request] = useSessionPackRpc();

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

  // info 外部会话列表
  const [foreignSource, setForeignSource] = useState<SessionPackForeignSource>('claude');
  const [foreignSessions, setForeignSessions] = useState<SessionPackForeignSession[]>([]);
  const [foreignBusy, setForeignBusy] = useState(false);
  const [foreignError, setForeignError] = useState('');
  const [importingPath, setImportingPath] = useState<string | null>(null);
  const [foreignNotice, setForeignNotice] = useState('');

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

  /** 刷新外部会话列表 */
  const handleForeignList = useCallback(async () => {
    setForeignBusy(true);
    setForeignError('');
    try {
      const response = await request({
        data: { action: 'foreign-list', source: foreignSource, maxSessions: 50 },
      });
      const result = response?.data;
      if (!result?.ok) {
        setForeignError(responseError(result, t('settings.sessionTransfer.foreignListFailed')));
        setForeignSessions([]);
        return;
      }
      setForeignSessions(result.sessions ?? []);
    } catch (error) {
      setForeignError(error instanceof Error ? error.message : String(error));
      setForeignSessions([]);
    } finally {
      setForeignBusy(false);
    }
  }, [foreignSource, request, t]);

  /** 导入单条外部会话 */
  const handleForeignImport = useCallback(
    async (session: SessionPackForeignSession) => {
      if (!workspaceKey) {
        setForeignError(t('settings.sessionTransfer.foreignWorkspaceMissing'));
        return;
      }
      setImportingPath(session.path);
      setForeignError('');
      setForeignNotice('');
      try {
        const response = await request({
          data: {
            action: 'foreign-import',
            source: foreignSource,
            sourcePath: session.path,
            workspaceKey,
            ...(session.title ? { title: session.title } : {}),
          },
        });
        const result = response?.data;
        if (!result?.ok) {
          setForeignError(responseError(result, t('settings.sessionTransfer.foreignImportFailed')));
          return;
        }
        setForeignNotice(
          t('settings.sessionTransfer.foreignImportDone', {
            title: result.title ?? session.title ?? result.threadId ?? '',
          }),
        );
      } catch (error) {
        setForeignError(error instanceof Error ? error.message : String(error));
      } finally {
        setImportingPath(null);
      }
    },
    [foreignSource, request, t, workspaceKey],
  );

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

        <div className="ref-settings-agent-card">
          <div className="ref-settings-agent-card-title">{t('settings.sessionTransfer.foreignTitle')}</div>
          <p className="ref-settings-agent-card-desc">{t('settings.sessionTransfer.foreignDesc')}</p>
          <div className="ref-settings-session-transfer-foreign-bar">
            <label className="ref-settings-field">
              <span>{t('settings.sessionTransfer.foreignSource')}</span>
              <select
                className="ref-settings-native-select"
                value={foreignSource}
                onChange={(event) =>
                  setForeignSource(event.target.value as SessionPackForeignSource)
                }
              >
                <option value="claude">Claude</option>
                <option value="codex">Codex</option>
                <option value="agy">Antigravity</option>
              </select>
            </label>
            <Button loading={foreignBusy} onClick={() => void handleForeignList()}>
              {t('settings.sessionTransfer.foreignRefresh')}
            </Button>
          </div>
          {foreignError ? (
            <p className="ref-settings-session-transfer-error" role="alert">
              {foreignError}
            </p>
          ) : null}
          {foreignNotice ? (
            <p className="ref-settings-session-transfer-summary" role="status">
              {foreignNotice}
            </p>
          ) : null}
          {foreignSessions.length === 0 ? (
            <div className="ref-settings-session-transfer-empty">
              {t('settings.sessionTransfer.foreignEmpty')}
            </div>
          ) : (
            <ul className="ref-settings-session-transfer-list">
              {foreignSessions.map((session) => (
                <li key={session.path} className="ref-settings-session-transfer-row">
                  <div className="ref-settings-session-transfer-row-main">
                    <span className="ref-settings-session-transfer-row-title">
                      {session.title || session.id}
                    </span>
                    <span className="ref-settings-session-transfer-row-desc">
                      {session.path}
                    </span>
                  </div>
                  <Button
                    size="small"
                    aria-label={t('settings.sessionTransfer.foreignImport')}
                    loading={importingPath === session.path}
                    disabled={importingPath !== null && importingPath !== session.path}
                    onClick={() => void handleForeignImport(session)}
                  >
                    {t('settings.sessionTransfer.foreignImport')}
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </section>
    </div>
  );
}
