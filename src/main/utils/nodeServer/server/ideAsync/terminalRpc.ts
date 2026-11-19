import net from 'node:net';
import type { LogicFuncProps } from '../../router';
import { aiLogger } from '../../../logger';
import { isTerminalSessionVisibleToWindow } from '../../../aiRuntime/ide/terminal/terminalSessionScopeCore';
import type { SshConfigHostPatch } from '../../../aiRuntime/ide/ssh/sshConfigWriterCore';

export type IdeTerminalRpcReq = {
  /** 终端动作（sessionCreate/sessionWrite/.../sftp* 等） */
  action?: string;
  /** 动作参数（与渲染层 shell.invoke 的实参列表一致，按序展开） */
  args?: unknown[];
  /** 调用方窗口身份（URL query yunaWinId），订阅类动作凭此定位 webContents */
  yunaWinId?: string;
};

export type IdeTerminalRpcResp = Record<string, unknown>;

type Props = LogicFuncProps<IdeTerminalRpcReq, IdeTerminalRpcResp>;

/** 本地端口连通性检测（800ms 超时） */
const checkLocalPort = (host: string, port: number): Promise<{ listening: boolean; error?: string }> =>
  new Promise((resolve) => {
    const socket = new net.Socket();
    const timer = setTimeout(() => {
      socket.destroy();
      resolve({ listening: false, error: 'timeout' });
    }, 800);
    socket.once('connect', () => {
      clearTimeout(timer);
      socket.destroy();
      resolve({ listening: true });
    });
    socket.once('error', (err: Error) => {
      clearTimeout(timer);
      resolve({ listening: false, error: err.message });
    });
    socket.connect(port, host);
  });

/** /ide/terminal/rpc 入口：终端会话/SFTP/密码/内置 profile 统一动作分发 */
export default async function (props: Props): Promise<IdeTerminalRpcResp> {
  const body = (props?.requestBody?.body ?? {}) as Record<string, unknown>;
  const action = typeof body.action === 'string' ? body.action : '';
  const callerWinId = typeof body.yunaWinId === 'string' ? body.yunaWinId : '';
  const args = Array.isArray(body.args) ? body.args : [];
  if (!action || !callerWinId) {
    return { ok: false, error: 'invalid-params' };
  }

  // info 延迟加载服务与窗口工厂，规避 main ↔ nodeServer 静态循环依赖
  const [sessionService, sftpService, secrets, builtinProfiles, factory, sshConfigWriter] = await Promise.all([
    import('../../../aiRuntime/ide/terminal/terminalSessionService'),
    import('../../../aiRuntime/ide/terminal/terminalSftpService'),
    import('../../../aiRuntime/ide/terminal/terminalProfileSecrets'),
    import('../../../aiRuntime/ide/terminal/terminalBuiltinProfiles'),
    import('../../../routerWin/ide/yunaAppWindow'),
    import('../../../aiRuntime/ide/ssh/sshConfigWriter'),
  ]);

  const arg = (index: number): unknown => args[index];
  const str = (index: number): string => (typeof args[index] === 'string' ? (args[index] as string) : '');

  /** 会话归属校验（可见即可操作语义）：不可见或不存在时返回错误码，可见返回 null */
  const sessionForbiddenError = (id: string): string | null => {
    const scope = sessionService.getTerminalSessionScope(id);
    if (!scope) {
      return 'session-not-found';
    }
    return isTerminalSessionVisibleToWindow(scope, callerWinId) ? null : 'session-forbidden';
  };

  switch (action) {
    case 'sessionCreate': {
      // info SSH profile 密码自动填充：按 profileId 解析密钥库
      const payload = { ...(arg(0) as Record<string, unknown>) } as Record<string, unknown>;
      const profileId = typeof payload.profileId === 'string' ? payload.profileId : '';
      const authMode = typeof payload.sshAuthMode === 'string' ? payload.sshAuthMode : 'auto';
      if (profileId && (!payload.sshAuthMode || authMode === 'auto' || authMode === 'password')) {
        const password = secrets.getTerminalProfilePassword(profileId);
        if (password) {
          payload.passwordAutofill = password;
        }
      }
      // info cwd 缺省/相对路径时按 IDE 工作区根解析（resolveCwdForSender：
      // info 新会话默认落在工作区根，修复"新建终端不在项目目录"）；SSH 会话不参与本地 cwd 解析；
      // info 参考项目根以绝对路径直通（终端持有 OS 级全盘权限）
      const rawCwd = typeof payload.cwd === 'string' ? payload.cwd.trim() : '';
      const isSshShell = payload.shell === 'ssh.exe' || payload.shell === 'ssh';
      if (!isSshShell) {
        // info cwd 按调用窗口生效根解析（窗口级工作区隔离：editor 窗口终端落自身项目根）
        const { resolveTerminalCwdForWindow } = await import('./workspaceWindowRoots');
        const resolved = resolveTerminalCwdForWindow(rawCwd, callerWinId);
        if (resolved) {
          payload.cwd = resolved;
        }
      }
      const session = await sessionService.createTerminalSession({
        ...(payload as Parameters<typeof sessionService.createTerminalSession>[0]),
        // info 窗口级归属隔离：窗口 UI 创建的会话仅归属窗口可见可操作（可见即可操作语义）
        origin: 'window',
        ownerWinId: callerWinId,
      });
      return { ok: true, session };
    }
    case 'sessionWrite': {
      const forbidden = sessionForbiddenError(str(0));
      if (forbidden) {
        return { ok: false, error: forbidden };
      }
      return { ok: sessionService.writeTerminalSession(str(0), str(1)) };
    }
    case 'sessionExecLine': {
      // info 命令写入调用窗口可见范围内最近创建的存活会话执行（无可见存活会话时诚实失败，避免假成功）
      const cmd = str(0);
      if (!cmd) {
        return { ok: false, error: 'empty-command' };
      }
      const target = sessionService
        .listTerminalSessions({ ownerWinId: callerWinId })
        .filter((s) => s.alive)
        .sort((a, b) => b.createdAt - a.createdAt)[0];
      if (!target) {
        return { ok: false, error: 'no-active-session' };
      }
      return { ok: sessionService.writeTerminalSession(target.id, `${cmd}\r`), sessionId: target.id };
    }
    case 'sessionResize': {
      const forbidden = sessionForbiddenError(str(0));
      if (forbidden) {
        return { ok: false, error: forbidden };
      }
      return {
        ok: sessionService.resizeTerminalSession(str(0), Number(arg(1)) || 80, Number(arg(2)) || 24),
      };
    }
    case 'sessionKill': {
      // info 归属校验：仅可关闭本窗口可见的会话（窗口会话互不联动；agent 会话全能终端可关）
      const forbidden = sessionForbiddenError(str(0));
      if (forbidden) {
        return { ok: false, error: forbidden };
      }
      return { ok: sessionService.killTerminalSession(str(0)) };
    }
    case 'sessionList':
      // info 按调用窗口过滤（agent 会话任意窗口可见；窗口会话仅归属窗口可见）
      return { ok: true, sessions: sessionService.listTerminalSessions({ ownerWinId: callerWinId }) };
    case 'sessionRespondToPrompt': {
      // info 认证提示专用写入：仅当会话存在 pendingAuthPrompt 守卫时写入（非裸 sessionWrite）
      const forbidden = sessionForbiddenError(str(0));
      if (forbidden) {
        return { ok: false, error: forbidden };
      }
      return { ok: sessionService.respondToTerminalSessionAuthPrompt(str(0), str(1)) };
    }
    case 'sessionBuffer': {
      // info 会话输出缓冲切片（默认末尾 16KB，maxBytes 可调上限；无会话时 slice 为 null）
      const forbidden = sessionForbiddenError(str(0));
      if (forbidden) {
        return { ok: false, error: forbidden };
      }
      return { ok: true, slice: sessionService.getTerminalBuffer(str(0), typeof arg(1) === 'number' ? (arg(1) as number) : undefined) };
    }
    case 'sessionInfo': {
      // info 按 id 读取会话信息（无会话时 session 为 null）
      const forbidden = sessionForbiddenError(str(0));
      if (forbidden) {
        return { ok: false, error: forbidden };
      }
      return { ok: true, session: sessionService.getTerminalSession(str(0)) };
    }
    case 'sessionSubscribe': {
      const win = factory.getYunaWindowById(callerWinId);
      if (!win) {
        return { ok: false, error: 'window-not-found' };
      }
      // info 归属校验：仅可订阅本窗口可见的会话
      const forbidden = sessionForbiddenError(str(0));
      if (forbidden) {
        return { ok: false, error: forbidden };
      }
      const slice = sessionService.subscribeToSession(str(0), win.webContents);
      if (!slice) {
        return { ok: false, error: 'session-not-found' };
      }
      return { ok: true, slice };
    }
    case 'sessionUnsubscribe': {
      const win = factory.getYunaWindowById(callerWinId);
      if (win) {
        sessionService.unsubscribeFromSession(str(0), win.webContents);
      }
      return { ok: true };
    }
    case 'sessionRename': {
      // info 归属校验：仅可重命名本窗口可见的会话
      const forbidden = sessionForbiddenError(str(0));
      if (forbidden) {
        return { ok: false, error: forbidden };
      }
      return { ok: sessionService.renameTerminalSession(str(0), str(1)) };
    }
    case 'sessionClearPrompt': {
      // info 归属校验：仅可清理本窗口可见会话的认证提示
      const forbidden = sessionForbiddenError(str(0));
      if (forbidden) {
        return { ok: false, error: forbidden };
      }
      return { ok: sessionService.clearTerminalAuthPrompt(str(0)) };
    }
    case 'listBuiltinProfiles': {
      // info 静态内置 Profile + codeCli 动态条目（已安装且已配置模型的编码 CLI，
      // info 凭据 env 仅注入 pty 进程不落渲染层；构建失败静默跳过不影响静态列表；
      // info 动态枚举结果缓存 15min，命中时直接复用）
      const staticProfiles = await builtinProfiles.listBuiltinTerminalProfiles();
      let profiles = staticProfiles;
      try {
        const { listCodeCliTerminalProfiles } = await import(
          '../../../aiRuntime/ide/terminal/terminalCodeCliProfiles'
        );
        profiles = [...staticProfiles, ...(await listCodeCliTerminalProfiles())];
      } catch (error) {
        aiLogger.warn(
          `[terminalRpc] codeCli 动态 Profile 枚举失败: ${error instanceof Error ? error.message : String(error)}`,
        );
      }
      return { ok: true, profiles };
    }
    case 'refreshBuiltinProfiles': {
      // info 设置页刷新按钮：强制失效 codeCli 动态枚举缓存后重建完整列表（结构与 listBuiltinProfiles 一致）
      const staticProfiles = await builtinProfiles.listBuiltinTerminalProfiles();
      let profiles = staticProfiles;
      try {
        const { refreshCodeCliTerminalProfiles } = await import(
          '../../../aiRuntime/ide/terminal/terminalCodeCliProfiles'
        );
        profiles = [...staticProfiles, ...(await refreshCodeCliTerminalProfiles())];
      } catch (error) {
        aiLogger.warn(
          `[terminalRpc] codeCli 动态 Profile 刷新失败: ${error instanceof Error ? error.message : String(error)}`,
        );
      }
      return { ok: true, profiles };
    }
    case 'profilePasswordState':
      return { ok: true, hasPassword: secrets.hasTerminalProfilePassword(str(0)) };
    case 'profilePasswordSet':
      return { ok: secrets.setTerminalProfilePassword(str(0), str(1)) };
    case 'profilePasswordClear':
      return { ok: secrets.clearTerminalProfilePassword(str(0)) };
    case 'profilePasswordCacheSet':
      return { ok: secrets.setTerminalProfileRuntimePassword(str(0), str(1)) };
    case 'settingsSync':
      // info 终端设置同步：落至 terminalProfileStore（IDE 内置 agent 的 terminal 工具数据源）
      return (await import('../../../aiRuntime/ide/terminal/terminalProfileStore'))
        .syncTerminalSettings(arg(0) ?? null) as IdeTerminalRpcResp;
    case 'portCheck': {
      const options = (arg(0) ?? {}) as { type?: string; host?: string; port?: number };
      // info remote/dynamic 均免本机探测（terminalSessionIpc status 契约）
      if (options.type === 'remote') {
        return { ok: true, status: 'remote-unchecked' };
      }
      if (options.type === 'dynamic') {
        return { ok: true, status: 'remote-unchecked' };
      }
      const host = typeof options.host === 'string' && options.host ? options.host : '127.0.0.1';
      const port = Number(options.port) || 0;
      if (!port) {
        return { ok: false, error: 'invalid-port' };
      }
      const probe = await checkLocalPort(host, port);
      return { ok: true, status: probe.listening ? 'listening' : 'closed' };
    }
    case 'sshConfigHostUpsert': {
      // info Host 增改：就地改写已知指令并保留未知指令/格式，写完回读生效值
      const payload = (arg(0) ?? {}) as {
        host?: unknown;
        patch?: unknown;
        configPath?: unknown;
        home?: unknown;
      };
      const host = typeof payload.host === 'string' ? payload.host : '';
      if (!host) {
        return { ok: false, error: 'invalid-host' };
      }
      const configPath =
        typeof payload.configPath === 'string' && payload.configPath
          ? payload.configPath
          : sshConfigWriter.defaultSshConfigPath();
      const result = await sshConfigWriter.upsertSshConfigHostFile({
        configPath,
        host,
        patch: (payload.patch ?? {}) as SshConfigHostPatch,
        ...(typeof payload.home === 'string' ? { home: payload.home } : {}),
      });
      return {
        ok: result.ok,
        changed: result.changed,
        effective: result.effective ?? null,
        ...(result.error ? { error: result.error } : {}),
      };
    }
    case 'sshConfigHostRemove': {
      // info Host 删除：整块移除，其余块与注释保持不变
      const payload = (arg(0) ?? {}) as { host?: unknown; configPath?: unknown; home?: unknown };
      const host = typeof payload.host === 'string' ? payload.host : '';
      if (!host) {
        return { ok: false, error: 'invalid-host' };
      }
      const configPath =
        typeof payload.configPath === 'string' && payload.configPath
          ? payload.configPath
          : sshConfigWriter.defaultSshConfigPath();
      const result = await sshConfigWriter.removeSshConfigHostFile({
        configPath,
        host,
        ...(typeof payload.home === 'string' ? { home: payload.home } : {}),
      });
      return {
        ok: result.ok,
        changed: result.changed,
        ...(result.error ? { error: result.error } : {}),
      };
    }
    case 'sftpConnect':
      return (await sftpService.openTerminalSftpConnection(
        arg(0) as Parameters<typeof sftpService.openTerminalSftpConnection>[0],
        arg(1) as { passwordOverride?: string | null },
      )) as IdeTerminalRpcResp;
    case 'sftpDisconnect':
      return { ok: await sftpService.closeTerminalSftpConnection(str(0)) };
    case 'sftpReconnectDelay':
      // info 连接中断后读取目标退避延迟，渲染层据此显示倒计时
      return {
        ok: true,
        retryAfterMs: sftpService.getTerminalSftpReconnectDelay(
          arg(0) as Parameters<typeof sftpService.getTerminalSftpReconnectDelay>[0],
        ),
      };
    case 'sftpList':
      return { ok: true, entries: await sftpService.listTerminalSftpDirectory(str(0), str(1)) };
    case 'sftpStat':
      return { ok: true, stat: await sftpService.statTerminalSftpPath(str(0), str(1)) };
    case 'sftpRealPath':
      return { ok: true, path: await sftpService.resolveTerminalSftpRealPath(str(0), str(1)) };
    case 'sftpMkdir':
      await sftpService.createTerminalSftpDirectory(str(0), str(1));
      return { ok: true };
    case 'sftpDelete':
      await sftpService.deleteTerminalSftpPath(str(0), str(1), arg(2) === true);
      return { ok: true };
    case 'sftpRename':
      await sftpService.renameTerminalSftpPath(str(0), str(1), str(2));
      return { ok: true };
    case 'sftpUploadFile':
      await sftpService.uploadTerminalSftpFile(str(0), str(1), str(2));
      return { ok: true };
    case 'sftpUploadDirectory':
      await sftpService.uploadTerminalSftpDirectory(str(0), str(1), str(2));
      return { ok: true };
    case 'sftpDownloadFile':
      await sftpService.downloadTerminalSftpFile(str(0), str(1), str(2));
      return { ok: true };
    case 'sftpDownloadDirectory':
      await sftpService.downloadTerminalSftpDirectory(str(0), str(1), str(2));
      return { ok: true };
    case 'sftpEditLocal':
      return (await sftpService.startTerminalSftpEditSession(
        str(0),
        str(1),
        typeof arg(2) === 'number' ? (arg(2) as number) : null,
      )) as IdeTerminalRpcResp;
    default:
      return { ok: false, error: `unknown-terminal-action: ${action}` };
  }
}
