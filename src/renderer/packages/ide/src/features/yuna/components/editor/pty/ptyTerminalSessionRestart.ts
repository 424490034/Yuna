/**
 * ptyTerminalSessionRestart — 终端会话重启。
 *
 * 复用既有 xterm 实例（保留 scrollback），结束旧进程并以原 cwd/尺寸重建新进程后重新附着。
 *
 * 本项目会话由主进程持有、无 in-place 重启 RPC，故实现为：
 * 1) 读取旧会话 cwd（term:sessionInfo，失败回落引擎 cwdRef 快照，均为空时省略）；
 * 2) 以 { cwd, shellIntegration, cols, rows } 创建新会话（term:sessionCreate）；
 * 3) 渲染层注册新会话 nonce（引擎重绑后按新会话 id 取回校验 OSC）；
 * 4) 交由引擎切换绑定会话 id 重新订阅（sessionSubscribe 回放去重逻辑复用）。
 */

import { createShellIntegrationNonce, registerShellIntegrationNonce } from '../../../../../../../agent-chat/src/components/editor/pty/shellIntegrationNonceRegistry';
import { loadTerminalSettings } from '../../../../../../../agent-chat/src/components/editor/terminalShared/terminalSettings';

/** 重启结果（oldSessionId 供面板执行 pane 树换绑与旧 pty 回收，避免 exit 监听误关标签） */
export type PtyTerminalSessionRestartResult =
  | { ok: true; sessionId: string; oldSessionId: string }
  | { ok: false; error: string };

/** 重启依赖：壳、旧会话 id 与尺寸快照 */
export type CreateRestartedSessionDeps = {
  shell: NonNullable<Window['yunaShell']>;
  /** 旧会话 id */
  oldSessionId: string;
  /** 引擎 cwdRef 快照（sessionInfo 失败时兜底） */
  fallbackCwd(): string;
  /** 当前终端列数（新会话尺寸对应，避免 80x24 默认闪变） */
  getCols(): number;
  /** 当前行数 */
  getRows(): number;
};

/**
 * 读取旧会话信息（cwd/title/shell）；失败返回 null（调用方兜底）。
 */
async function readSessionInfo(
  shell: NonNullable<Window['yunaShell']>,
  sessionId: string,
): Promise<{ cwd?: string; title?: string; shell?: string } | null> {
  try {
    const raw = (await shell.invoke('term:sessionInfo', sessionId)) as
      | { ok?: boolean; session?: { cwd?: string; title?: string; shell?: string } }
      | null;
    if (raw?.ok && raw.session) {
      return raw.session;
    }
  } catch {
    /* ignore：读取失败走兜底 cwd */
  }
  return null;
}

/**
 * 创建重启用新会话：保留旧会话 cwd 注入新会话；shell integration nonce 由渲染层生成下发。
 * 只创建不绑定：绑定切换由引擎 setBoundSessionId 完成（复用 sessionSubscribe 回放去重）。
 * cwd 三级兜底：主进程权威值 → 引擎快照 → 省略（主进程按调用窗口工作区根解析）；
 * 会话已失效且快照为空时省略 cwd，重启仍可原地复活会话。
 */
export async function createRestartedSession(deps: CreateRestartedSessionDeps): Promise<PtyTerminalSessionRestartResult> {
  const { shell, oldSessionId, fallbackCwd, getCols, getRows } = deps;

  // 1) 旧会话信息：cwd 优先取主进程权威值，失败回落引擎快照；title 保留（尽力维持标签标题）
  const info = await readSessionInfo(shell, oldSessionId);
  const cwd = (typeof info?.cwd === 'string' && info.cwd) || fallbackCwd();

  // 2) 组装 payload：尺寸对应 + shell integration（开关关闭时不下发，回落启发式）；
  //    cwd 有值才下发，省略时主进程按调用窗口生效根解析（空值缺省窗口工作区根）
  const payload: Record<string, unknown> = { cols: getCols(), rows: getRows() };
  if (cwd) {
    payload.cwd = cwd;
  }
  let pendingNonce: string | null = null;
  if (loadTerminalSettings().shellIntegration?.enabled !== false) {
    const nonce = createShellIntegrationNonce();
    payload.shellIntegration = { enabled: true, nonce };
    pendingNonce = nonce;
  }

  const raw = (await shell.invoke('term:sessionCreate', payload)) as
    | { ok?: boolean; session?: { id?: string; title?: string }; error?: string }
    | null;
  if (!raw?.ok || !raw.session?.id) {
    return { ok: false, error: raw?.error ?? 'session-create-failed' };
  }
  const newSessionId = raw.session.id;

  // 3) nonce 按新会话 id 登记（引擎重绑装配时取回校验 OSC；注册失败仅损失信任链）
  if (pendingNonce) {
    registerShellIntegrationNonce(newSessionId, pendingNonce);
  }

  // 4) 尽力保留标签标题（失败静默，不影响重启主流程）
  if (info?.title && info.title !== raw.session.title) {
    void shell.invoke('term:sessionRename', newSessionId, info.title).catch(() => {
      /* ignore */
    });
  }

  return { ok: true, sessionId: newSessionId, oldSessionId };
}
