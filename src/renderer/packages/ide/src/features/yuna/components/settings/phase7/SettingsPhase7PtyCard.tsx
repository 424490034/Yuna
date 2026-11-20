/**
 * PTY 终端卡片：启动受控 PTY 会话并执行读写、尺寸调整与停止。
 */

import { useCallback, useMemo, useState } from 'react';
import type { ChangeEvent } from 'react';
import { usePhase7Runtime } from '../../../../../../../../src/hooks/usePhase7Runtime';

/** PTY 会话快照（字段可能缺省） */
interface PtySessionSnapshot {
  sessionId?: string;
  providerId?: string;
  status?: string;
  cols?: number;
  rows?: number;
  pid?: number;
  ownerId?: string | null;
}

/** PTY 运行时载荷（字段可能缺省） */
interface PtyRuntimePayload {
  action?: string;
  sessions?: PtySessionSnapshot[];
  session?: PtySessionSnapshot;
  output?: string;
}

/** Shell 候选项 */
const SHELL_OPTIONS = ['powershell', 'cmd', 'bash', 'zsh', 'sh'] as const;

/** Shell 取值类型 */
type ShellOption = (typeof SHELL_OPTIONS)[number];

/** 固定归属标识 */
const PTY_OWNER = 'phase7-ui';

/** 输出读取字符上限 */
const PTY_OUTPUT_MAX_CHARS = 32768;

/** 表单状态 */
interface PtyFormState {
  shell: ShellOption;
  cwd: string;
  rootsText: string;
  sessionId: string;
  colsText: string;
  rowsText: string;
  writeText: string;
}

/** 字段属性 */
interface PtyFieldProps {
  id: string;
  label: string;
  value: string;
  type?: 'text' | 'number';
  multiline?: boolean;
  onChange: (value: string) => void;
}

/** 解析整数输入 */
function parseInteger(value: string, fallback: number): number {
  /** 解析结果 */
  const parsed = Number.parseInt(value, 10);
  return Number.isFinite(parsed) ? parsed : fallback;
}

/** 按行解析根目录 */
function parseRoots(value: string): string[] {
  return value.split('\n').map((line) => line.trim()).filter((line) => line.length > 0);
}

/** 渲染单行或多行表单字段 */
function PtyField({ id, label, value, type = 'text', multiline = false, onChange }: PtyFieldProps) {
  /** 变更处理 */
  const handleChange = (event: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
    onChange(event.target.value);
  return (
    <div className="ref-settings-field">
      <label className="ref-settings-git-label" htmlFor={id}>{label}</label>
      {multiline ? (
        <textarea id={id} className="ref-settings-search-textarea" aria-label={label} value={value} onChange={handleChange} />
      ) : (
        <input id={id} className="ref-settings-a-input-full" aria-label={label} type={type} value={value} onChange={handleChange} />
      )}
    </div>
  );
}

/** PTY 终端卡片 */
export function SettingsPhase7PtyCard() {
  /** 启动域运行时状态（手动触发） */
  const { error, loading, run } = usePhase7Runtime<PtyRuntimePayload>({ domain: 'launch' });
  /** 表单状态 */
  const [form, setForm] = useState<PtyFormState>({ shell: 'powershell', cwd: '', rootsText: '', sessionId: '', colsText: '80', rowsText: '24', writeText: '' });
  /** 会话列表 */
  const [sessions, setSessions] = useState<PtySessionSnapshot[]>([]);
  /** 输出文本 */
  const [output, setOutput] = useState('');
  /** 动作成功提示 */
  const [notice, setNotice] = useState('');

  /** 更新表单字段 */
  const updateForm = useCallback(<K extends keyof PtyFormState>(key: K, value: PtyFormState[K]) => {
    setForm((prev) => ({ ...prev, [key]: value }));
  }, []);
  /** 允许根目录列表 */
  const allowedRoots = useMemo(() => parseRoots(form.rootsText), [form.rootsText]);
  /** 列数 */
  const cols = useMemo(() => parseInteger(form.colsText, 80), [form.colsText]);
  /** 行数 */
  const rows = useMemo(() => parseInteger(form.rowsText, 24), [form.rowsText]);
  /** 生效会话标识：优先输入，缺省取列表首个会话 */
  const activeSessionId = useMemo(() => {
    /** 输入框中的会话标识 */
    const typed = form.sessionId.trim();
    return typed || sessions[0]?.sessionId || '';
  }, [form.sessionId, sessions]);

  /** 启动按钮是否禁用 */
  const startDisabled = loading || form.cwd.trim().length === 0 || allowedRoots.length === 0;
  /** 会话动作是否禁用 */
  const sessionDisabled = loading || activeSessionId.length === 0;
  /** 写入按钮是否禁用 */
  const writeDisabled = sessionDisabled || form.writeText.length === 0;
  /** 尺寸按钮是否禁用 */
  const resizeDisabled = sessionDisabled || cols <= 0 || rows <= 0;

  /** 读取会话列表 */
  const refreshSessions = useCallback(async () => {
    /** 列表结果 */
    const result = await run('ptyList', { enabled: true, owner: PTY_OWNER });
    if (result.ok && Array.isArray(result.data.sessions)) setSessions(result.data.sessions);
  }, [run]);

  /** 启动会话 */
  const handleStart = useCallback(async () => {
    if (startDisabled) return;
    setNotice('');
    /** 启动结果 */
    const result = await run('ptyStart', {
      enabled: true, providerId: form.shell, cwd: form.cwd.trim(), allowedRoots, cols, rows, owner: PTY_OWNER,
      ...(form.sessionId.trim() ? { sessionId: form.sessionId.trim() } : {}),
    });
    if (!result.ok) return;
    await refreshSessions();
    setNotice('会话启动成功');
  }, [allowedRoots, cols, form.cwd, form.sessionId, form.shell, refreshSessions, rows, run, startDisabled]);

  /** 读取输出 */
  const handleOutput = useCallback(async () => {
    if (sessionDisabled) return;
    setNotice('');
    /** 输出结果 */
    const result = await run('ptyOutput', {
      enabled: true, owner: PTY_OWNER, sessionId: activeSessionId, maxChars: PTY_OUTPUT_MAX_CHARS,
    });
    if (result.ok && typeof result.data.output === 'string') setOutput(result.data.output);
  }, [activeSessionId, run, sessionDisabled]);

  /** 写入内容 */
  const handleWrite = useCallback(async () => {
    if (writeDisabled) return;
    setNotice('');
    /** 写入结果 */
    const result = await run('ptyWrite', {
      enabled: true, owner: PTY_OWNER, sessionId: activeSessionId, data: form.writeText,
    });
    if (result.ok) setNotice('写入成功');
  }, [activeSessionId, form.writeText, run, writeDisabled]);

  /** 调整尺寸 */
  const handleResize = useCallback(async () => {
    if (resizeDisabled) return;
    setNotice('');
    /** 尺寸结果 */
    const result = await run('ptyResize', {
      enabled: true, owner: PTY_OWNER, sessionId: activeSessionId, cols, rows,
    });
    if (result.ok) setNotice('尺寸调整成功');
  }, [activeSessionId, cols, resizeDisabled, rows, run]);

  /** 停止会话 */
  const handleStop = useCallback(async () => {
    if (sessionDisabled) return;
    setNotice('');
    /** 停止结果 */
    const result = await run('ptyStop', { enabled: true, owner: PTY_OWNER, sessionId: activeSessionId });
    if (!result.ok) return;
    await refreshSessions();
    setNotice('会话已停止');
  }, [activeSessionId, refreshSessions, run, sessionDisabled]);

  return (
    <div className="ref-settings-agent-card" data-testid="settings-phase7-pty-card">
      <div className="ref-settings-agent-card-title">PTY 终端</div>
      <p className="ref-settings-agent-card-desc">启动受控 PTY 会话，支持读写、调整尺寸、读取输出与停止。</p>

      <div className="ref-settings-field">
        <label className="ref-settings-git-label" htmlFor="phase7-pty-shell">Shell</label>
        <select id="phase7-pty-shell" className="ref-settings-native-select" aria-label="Shell" value={form.shell} onChange={(event) => updateForm('shell', event.target.value as ShellOption)}>
          {SHELL_OPTIONS.map((option) => <option key={option} value={option}>{option}</option>)}
        </select>
      </div>
      <PtyField id="phase7-pty-cwd" label="工作目录" value={form.cwd} onChange={(value) => updateForm('cwd', value)} />
      <PtyField id="phase7-pty-roots" label="允许根目录（每行一个）" value={form.rootsText} multiline onChange={(value) => updateForm('rootsText', value)} />
      <PtyField id="phase7-pty-session" label="会话 ID（可选）" value={form.sessionId} onChange={(value) => updateForm('sessionId', value)} />
      <PtyField id="phase7-pty-cols" label="列数" value={form.colsText} type="number" onChange={(value) => updateForm('colsText', value)} />
      <PtyField id="phase7-pty-rows" label="行数" value={form.rowsText} type="number" onChange={(value) => updateForm('rowsText', value)} />
      <PtyField id="phase7-pty-write" label="写入内容" value={form.writeText} multiline onChange={(value) => updateForm('writeText', value)} />

      <div className="ref-settings-field-row ref-settings-field-row--wrap">
        <button type="button" className="ref-settings-agent-new-btn" disabled={startDisabled} onClick={() => void handleStart()}>启动会话</button>
        <button type="button" className="ref-settings-agent-new-btn" disabled={loading} onClick={() => void refreshSessions()}>刷新会话</button>
        <button type="button" className="ref-settings-agent-new-btn" disabled={sessionDisabled} onClick={() => void handleOutput()}>读取输出</button>
        <button type="button" className="ref-settings-agent-new-btn" disabled={writeDisabled} onClick={() => void handleWrite()}>写入</button>
        <button type="button" className="ref-settings-agent-new-btn" disabled={resizeDisabled} onClick={() => void handleResize()}>调整尺寸</button>
        <button type="button" className="ref-settings-agent-new-btn" disabled={sessionDisabled} onClick={() => void handleStop()}>停止</button>
      </div>

      {loading ? <p className="ref-settings-field-hint" role="status">执行中...</p> : null}
      {error ? <div className="ref-settings-plugins-inline-error" role="alert">{`执行失败：${error.error}`}</div> : null}
      {notice ? <div className="ref-settings-plugins-inline-notice" role="status">{notice}</div> : null}
      {!loading && sessions.length === 0 ? <p className="ref-settings-field-hint" role="status">暂无 PTY 会话</p> : null}

      {sessions.map((session, index) => {
        /** 会话标识 */
        const sessionId = session.sessionId ?? '';
        /** 当前会话是否被选中 */
        const selected = sessionId.length > 0 && sessionId === activeSessionId;
        return (
          <div key={sessionId || `${session.providerId ?? 'pty'}-${index}`} className="ref-settings-field">
            <button type="button" className="ref-settings-agent-new-btn" aria-pressed={selected} onClick={() => updateForm('sessionId', sessionId)}>
              {sessionId || '未命名会话'}
            </button>
            <p className="ref-settings-field-hint">{`提供方：${session.providerId ?? '未知'} · 状态：${session.status ?? '未知'}`}</p>
            <p className="ref-settings-field-hint">{`列 ${session.cols ?? '-'} · 行 ${session.rows ?? '-'} · 进程 ${session.pid ?? '-'} · 归属 ${session.ownerId ?? '未知'}`}</p>
          </div>
        );
      })}

      {output ? <pre className="ref-agent-structured-value">{output}</pre> : null}
    </div>
  );
}

