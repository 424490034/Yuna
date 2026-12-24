/**
 * MCP OAuth 授权信息块：真实授权地址展示、复制、本地打开与等待/超时/失败态。
 *
 * 口径：地址来自宿主回传的真实授权流程，这里只做展示与复制，绝不自行拼接。
 */
import { useI18n } from '../../i18n';
import { IconArrowUpRight, IconCloseSmall, IconCopy } from '../common/icons';

/** 授权块展示态 */
export type McpAuthBlockPhase = 'waiting' | 'timeout' | 'failed';

/** 授权块属性 */
export interface McpAuthorizationBlockProps {
  /** 真实授权地址 */
  url: string;
  /** 当前阶段 */
  phase: McpAuthBlockPhase;
  /** 失败原因（failed 态携带） */
  error?: string;
  /** 是否已复制 */
  copied: boolean;
  /** 复制授权地址 */
  onCopy: () => void;
  /** 在本地打开授权地址 */
  onOpen: () => void;
  /** 关闭授权块 */
  onDismiss: () => void;
}

/** MCP OAuth 授权信息块 */
export function McpAuthorizationBlock({
  url,
  phase,
  error,
  copied,
  onCopy,
  onOpen,
  onDismiss,
}: McpAuthorizationBlockProps) {
  const { t } = useI18n();
  // info 阶段文案：等待 / 超时 / 失败
  const phaseLabel =
    phase === 'waiting'
      ? t('mcp.auth.block.waiting')
      : phase === 'timeout'
        ? t('mcp.auth.block.timeout')
        : t('mcp.auth.block.failed');

  return (
    <div className="ref-mcp-auth-block">
      <div className="ref-mcp-auth-block-head">
        <span className="ref-mcp-auth-block-title">{t('mcp.auth.block.title')}</span>
        <span
          className={`ref-mcp-auth-block-state ref-mcp-auth-block-state--${phase}`}
          aria-live="polite"
        >
          {phaseLabel}
        </span>
        <button
          type="button"
          className="ref-mcp-auth-block-dismiss"
          title={t('mcp.auth.block.dismiss')}
          aria-label={t('mcp.auth.block.dismiss')}
          onClick={onDismiss}
        >
          <IconCloseSmall />
        </button>
      </div>

      <div className="ref-mcp-auth-block-url" title={url}>
        <span className="ref-mcp-auth-block-url-label">{t('mcp.auth.block.urlLabel')}</span>
        <code className="ref-mcp-auth-block-url-value">{url}</code>
      </div>

      <div className="ref-mcp-auth-block-actions">
        <button
          type="button"
          className="ref-mcp-auth-block-button"
          title={t('mcp.auth.block.copy')}
          aria-label={t('mcp.auth.block.copy')}
          onClick={onCopy}
        >
          <IconCopy />
          <span>{copied ? t('mcp.auth.block.copied') : t('mcp.auth.block.copy')}</span>
        </button>
        <button
          type="button"
          className="ref-mcp-auth-block-button"
          title={t('mcp.auth.block.open')}
          aria-label={t('mcp.auth.block.open')}
          onClick={onOpen}
        >
          <IconArrowUpRight />
          <span>{t('mcp.auth.block.open')}</span>
        </button>
      </div>

      <p className="ref-mcp-auth-block-hint">{t('mcp.auth.block.hint')}</p>

      {phase === 'failed' && error ? (
        <p className="ref-mcp-auth-block-error">{error}</p>
      ) : null}
    </div>
  );
}
