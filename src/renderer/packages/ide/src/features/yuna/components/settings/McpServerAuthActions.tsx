/**
 * MCP 远程 server 授权治理操作
 *
 * 口径：
 * - 重新授权：清空旧凭据后重连，由宿主在 401 时拉起授权流程；
 * - 取消授权：清空凭据并断开连接；
 * - 授权地址来自宿主回传的真实授权流程，界面只展示/复制，绝不自行拼接；
 * - 请求期间按钮禁用并展示进行中状态，失败提示真实原因。
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { message } from 'antd';
import { useI18n } from '../../i18n';
import { McpAuthorizationBlock, type McpAuthBlockPhase } from './McpAuthorizationBlock';

/** 组件属性 */
export interface McpServerAuthActionsProps {
  /** server id */
  serverId: string;
  /** 宿主壳（缺失时不展示入口） */
  shell: NonNullable<Window['yunaShell']> | null;
  /** 操作完成后回调（刷新状态用） */
  onDone?: () => void;
}

/** 进行中的动作 */
type PendingAction = 'reauth' | 'unauthorize' | null;

/** 授权操作回包（仅消费宿主已回传的真实字段） */
interface AuthResponse {
  /** 是否成功 */
  ok?: boolean;
  /** 失败原因 */
  error?: string;
  /** 操作后运行时状态 */
  status?: string;
  /** 真实授权流程产出的授权地址 */
  authorizationUrl?: string;
}

/** 授权块数据 */
interface AuthBlockState {
  /** 授权地址（真实值，不加工） */
  url: string;
  /** 当前阶段 */
  phase: McpAuthBlockPhase;
  /** 失败原因（failed 态携带） */
  error?: string;
}

/** 等待授权超时时间（与宿主回调等待窗口一致） */
const AUTH_WAIT_TIMEOUT_MS = 300_000;
/** 复制成功提示复位时间 */
const COPY_RESET_MS = 2_000;

/** 依据宿主回包解析授权块阶段 */
function resolvePhase(response: AuthResponse): McpAuthBlockPhase {
  if (response.status === 'pending-auth') {
    return 'waiting';
  }
  if (/timeout|timed out|超时/i.test(response.error ?? '')) {
    return 'timeout';
  }
  return 'failed';
}

/** 远程 server 授权操作按钮组与授权信息块 */
export function McpServerAuthActions({ serverId, shell, onDone }: McpServerAuthActionsProps) {
  const { t } = useI18n();
  // info 进行中的动作（按钮禁用依据）
  const [pending, setPending] = useState<PendingAction>(null);
  // info 授权信息块（无真实地址时不渲染）
  const [block, setBlock] = useState<AuthBlockState | null>(null);
  // info 复制成功态（2s 后复位）
  const [copied, setCopied] = useState(false);
  // info 等待超时定时器
  const timeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  // info 复制复位定时器
  const copyResetRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  /** 清理等待超时定时器 */
  const clearAuthTimer = useCallback((): void => {
    if (timeoutRef.current) {
      clearTimeout(timeoutRef.current);
      timeoutRef.current = null;
    }
  }, []);

  /** 清理复制复位定时器 */
  const clearCopyTimer = useCallback((): void => {
    if (copyResetRef.current) {
      clearTimeout(copyResetRef.current);
      copyResetRef.current = null;
    }
  }, []);

  // info 卸载时清理全部定时器，避免泄漏
  useEffect(
    () => () => {
      clearAuthTimer();
      clearCopyTimer();
    },
    [clearAuthTimer, clearCopyTimer]
  );

  /** 复制授权地址（优先主进程剪贴板，回退浏览器 API） */
  const copyUrl = useCallback(
    async (url: string): Promise<void> => {
      if (!url) {
        return;
      }
      try {
        let done = false;
        if (shell) {
          const result = (await shell.invoke('clipboard:writeText', url)) as
            | { ok?: boolean }
            | undefined;
          done = !result || result.ok !== false;
        }
        if (!done) {
          await navigator.clipboard.writeText(url);
        }
        setCopied(true);
        clearCopyTimer();
        copyResetRef.current = setTimeout(() => setCopied(false), COPY_RESET_MS);
      } catch {
        message.error(t('mcp.auth.block.copyFailed'));
      }
    },
    [clearCopyTimer, shell, t]
  );

  /** 在本地系统浏览器打开授权地址 */
  const openUrl = useCallback(
    (url: string): void => {
      if (!shell || !url) {
        return;
      }
      void shell.invoke('shell:openExternalUrl', url).catch(() => undefined);
    },
    [shell]
  );

  /** 关闭授权信息块 */
  const dismiss = useCallback((): void => {
    clearAuthTimer();
    setBlock(null);
    setCopied(false);
  }, [clearAuthTimer]);

  /** 执行授权动作（失败提示原因，结束后刷新状态） */
  const run = useCallback(
    async (action: Exclude<PendingAction, null>): Promise<void> => {
      if (!shell || pending) {
        return;
      }
      setPending(action);
      if (action === 'reauth') {
        clearAuthTimer();
        setBlock(null);
        setCopied(false);
      }
      try {
        const channel = action === 'reauth' ? 'mcp:reauthServer' : 'mcp:unauthorizeServer';
        const resp = (await shell.invoke(channel, { serverId })) as AuthResponse | null | undefined;
        if (!resp || resp.ok === false) {
          const failReason = resp?.error ?? t('mcp.action.authFailed');
          const rawUrl = typeof resp?.authorizationUrl === 'string' ? resp.authorizationUrl.trim() : '';
          // info 只有拿到真实授权地址才展示授权块，避免出现空块
          if (action === 'reauth' && rawUrl) {
            const phase = resolvePhase(resp ?? {});
            setBlock({ url: rawUrl, phase, ...(resp?.error ? { error: resp.error } : {}) });
            if (phase === 'waiting') {
              // info 等待窗口内未完成则翻转为超时提示，用户仍可复制地址手动打开
              clearAuthTimer();
              timeoutRef.current = setTimeout(() => {
                setBlock((prev) => (prev && prev.phase === 'waiting' ? { ...prev, phase: 'timeout' } : prev));
              }, AUTH_WAIT_TIMEOUT_MS);
            } else {
              message.error(failReason);
            }
            return;
          }
          message.error(failReason);
          return;
        }
        message.success(
          action === 'reauth' ? t('mcp.action.reauthOk') : t('mcp.action.unauthorizeOk')
        );
        if (action === 'reauth') {
          clearAuthTimer();
          setBlock(null);
          setCopied(false);
        }
      } catch {
        message.error(t('mcp.action.authFailed'));
      } finally {
        setPending(null);
        onDone?.();
      }
    },
    [clearAuthTimer, onDone, pending, serverId, shell, t]
  );

  if (!shell) {
    return null;
  }

  return (
    <div className="ref-mcp-auth">
      <div className="ref-mcp-auth-actions">
        <button
          type="button"
          className="ref-mcp-auth-action"
          disabled={pending !== null}
          aria-busy={pending === 'reauth'}
          title={t('mcp.action.reauth')}
          aria-label={t('mcp.action.reauth')}
          onClick={() => void run('reauth')}
        >
          {pending === 'reauth' ? t('mcp.action.pending') : t('mcp.action.reauth')}
        </button>
        <button
          type="button"
          className="ref-mcp-auth-action"
          disabled={pending !== null}
          aria-busy={pending === 'unauthorize'}
          title={t('mcp.action.unauthorize')}
          aria-label={t('mcp.action.unauthorize')}
          onClick={() => void run('unauthorize')}
        >
          {pending === 'unauthorize' ? t('mcp.action.pending') : t('mcp.action.unauthorize')}
        </button>
      </div>

      {block ? (
        <McpAuthorizationBlock
          url={block.url}
          phase={block.phase}
          {...(block.error ? { error: block.error } : {})}
          copied={copied}
          onCopy={() => void copyUrl(block.url)}
          onOpen={() => openUrl(block.url)}
          onDismiss={dismiss}
        />
      ) : null}
    </div>
  );
}
