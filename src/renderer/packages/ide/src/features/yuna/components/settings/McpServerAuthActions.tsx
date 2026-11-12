/**
 * MCP 远程 server 授权治理操作
 *
 * 口径：
 * - 重新授权：清空旧凭据后重连，由宿主在 401 时拉起授权流程；
 * - 取消授权：清空凭据并断开连接；
 * - 请求期间按钮禁用并展示进行中状态，失败提示真实原因。
 */
import { useCallback, useState } from 'react';
import { message } from 'antd';
import { useI18n } from '../../i18n';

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

/** 授权操作回包 */
interface AuthResponse {
  /** 是否成功 */
  ok?: boolean;
  /** 失败原因 */
  error?: string;
}

/** 远程 server 授权操作按钮组 */
export function McpServerAuthActions({ serverId, shell, onDone }: McpServerAuthActionsProps) {
  const { t } = useI18n();
  const [pending, setPending] = useState<PendingAction>(null);

  /** 执行授权动作（失败提示原因，结束后刷新状态） */
  const run = useCallback(
    async (action: Exclude<PendingAction, null>): Promise<void> => {
      if (!shell || pending) {
        return;
      }
      setPending(action);
      try {
        const channel = action === 'reauth' ? 'mcp:reauthServer' : 'mcp:unauthorizeServer';
        const resp = (await shell.invoke(channel, { serverId })) as AuthResponse | null | undefined;
        if (!resp || resp.ok === false) {
          message.error(resp?.error ?? t('mcp.action.authFailed'));
          return;
        }
        message.success(
          action === 'reauth' ? t('mcp.action.reauthOk') : t('mcp.action.unauthorizeOk')
        );
      } catch {
        message.error(t('mcp.action.authFailed'));
      } finally {
        setPending(null);
        onDone?.();
      }
    },
    [onDone, pending, serverId, shell, t]
  );

  if (!shell) {
    return null;
  }

  return (
    <>
      <button
        type="button"
        className="ref-mcp-auth-action"
        disabled={pending !== null}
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
        title={t('mcp.action.unauthorize')}
        aria-label={t('mcp.action.unauthorize')}
        onClick={() => void run('unauthorize')}
      >
        {pending === 'unauthorize' ? t('mcp.action.pending') : t('mcp.action.unauthorize')}
      </button>
    </>
  );
}
