/** 外部会话卡：来源列举、当前目录/全部项目切换与单条导入。 */

import { useCallback, useMemo, useState } from 'react';
import { Button } from 'antd';

import { useI18n } from '../../../i18n';
import { useSessionPackRpc } from '../../../apis/sessionPack';
import type {
  SessionPackForeignSession,
  SessionPackForeignSource,
  SessionPackRpcResult,
} from '../../../types/sessionPackRpcTypes';

/** 组件属性 */
interface Props {
  /** 当前工作区键（默认按此目录筛选） */
  workspaceKey: string;
}

/** 会话列表范围 */
type ForeignScope = 'folder' | 'all';

/** 读取响应错误文案 */
function responseError(result: SessionPackRpcResult | undefined, fallback: string): string {
  if (!result) {
    return fallback;
  }
  return result.error || result.code || fallback;
}

/** 路径归一化：统一分隔符、去尾斜杠、忽略大小写 */
function normalizePath(value: string): string {
  return value.replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase();
}

/** 外部会话卡 */
export function SettingsSessionTransferForeignCard({ workspaceKey }: Props) {
  const { t } = useI18n();
  const [, request] = useSessionPackRpc();

  // info 列表与请求状态
  const [source, setSource] = useState<SessionPackForeignSource>('claude');
  const [sessions, setSessions] = useState<SessionPackForeignSession[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [importingPath, setImportingPath] = useState<string | null>(null);
  const [notice, setNotice] = useState('');
  // info 默认定位当前目录，可切换为全部项目
  const [scope, setScope] = useState<ForeignScope>('folder');

  /** 当前目录外的其余项目会话 */
  const folderSessions = useMemo(() => {
    const here = normalizePath(workspaceKey);
    if (!here) {
      return sessions;
    }
    return sessions.filter((session) => normalizePath(session.cwd) === here);
  }, [sessions, workspaceKey]);

  /** 当前范围下可见的会话 */
  const visibleSessions = scope === 'all' ? sessions : folderSessions;

  /** 刷新外部会话列表 */
  const handleList = useCallback(async () => {
    setBusy(true);
    setError('');
    try {
      const response = await request({
        data: { action: 'foreign-list', source, maxSessions: 50 },
      });
      const result = response?.data;
      if (!result?.ok) {
        setError(responseError(result, t('settings.sessionTransfer.foreignListFailed')));
        setSessions([]);
        return;
      }
      setSessions(result.sessions ?? []);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setSessions([]);
    } finally {
      setBusy(false);
    }
  }, [source, request, t]);

  /** 导入单条外部会话 */
  const handleImport = useCallback(
    async (session: SessionPackForeignSession) => {
      if (!workspaceKey) {
        setError(t('settings.sessionTransfer.foreignWorkspaceMissing'));
        return;
      }
      setImportingPath(session.path);
      setError('');
      setNotice('');
      try {
        const response = await request({
          data: {
            action: 'foreign-import',
            source,
            sourcePath: session.path,
            workspaceKey,
            ...(session.title ? { title: session.title } : {}),
          },
        });
        const result = response?.data;
        if (!result?.ok) {
          setError(responseError(result, t('settings.sessionTransfer.foreignImportFailed')));
          return;
        }
        setNotice(
          t('settings.sessionTransfer.foreignImportDone', {
            title: result.title ?? session.title ?? result.threadId ?? '',
          }),
        );
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err));
      } finally {
        setImportingPath(null);
      }
    },
    [source, request, t, workspaceKey],
  );

  return (
    <div className="ref-settings-agent-card">
      <div className="ref-settings-agent-card-title">{t('settings.sessionTransfer.foreignTitle')}</div>
      <p className="ref-settings-agent-card-desc">{t('settings.sessionTransfer.foreignDesc')}</p>
      <div className="ref-settings-session-transfer-foreign-bar">
        <label className="ref-settings-field">
          <span>{t('settings.sessionTransfer.foreignSource')}</span>
          <select
            className="ref-settings-native-select"
            value={source}
            onChange={(event) => setSource(event.target.value as SessionPackForeignSource)}
          >
            <option value="claude">Claude</option>
            <option value="codex">Codex</option>
            <option value="agy">Antigravity</option>
          </select>
        </label>
        <Button loading={busy} onClick={() => void handleList()}>
          {t('settings.sessionTransfer.foreignRefresh')}
        </Button>
      </div>
      <div className="ref-settings-session-transfer-scope" role="group" aria-label={t('settings.sessionTransfer.foreignScope')}>
        <button
          type="button"
          aria-pressed={scope === 'folder'}
          className={`ref-settings-session-transfer-scope-btn${scope === 'folder' ? ' is-active' : ''}`}
          onClick={() => setScope('folder')}
        >
          {t('settings.sessionTransfer.scopeFolder')}
        </button>
        <button
          type="button"
          aria-pressed={scope === 'all'}
          className={`ref-settings-session-transfer-scope-btn${scope === 'all' ? ' is-active' : ''}`}
          onClick={() => setScope('all')}
        >
          {t('settings.sessionTransfer.scopeAll')}
        </button>
      </div>
      {error ? (
        <p className="ref-settings-session-transfer-error" role="alert">
          {error}
        </p>
      ) : null}
      {notice ? (
        <p className="ref-settings-session-transfer-summary" role="status">
          {notice}
        </p>
      ) : null}
      {visibleSessions.length === 0 ? (
        <div className="ref-settings-session-transfer-empty">
          {t('settings.sessionTransfer.foreignEmpty')}
        </div>
      ) : (
        <ul className="ref-settings-session-transfer-list">
          {visibleSessions.map((session) => (
            <li key={session.path} className="ref-settings-session-transfer-row">
              <div className="ref-settings-session-transfer-row-main">
                <span className="ref-settings-session-transfer-row-title">
                  {session.title || session.id}
                </span>
                <span className="ref-settings-session-transfer-row-desc">{session.path}</span>
              </div>
              <Button
                size="small"
                aria-label={t('settings.sessionTransfer.foreignImport')}
                loading={importingPath === session.path}
                disabled={importingPath !== null && importingPath !== session.path}
                onClick={() => void handleImport(session)}
              >
                {t('settings.sessionTransfer.foreignImport')}
              </Button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
