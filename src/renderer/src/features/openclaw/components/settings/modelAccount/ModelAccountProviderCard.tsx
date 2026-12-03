/**
 * Model account 单个 Provider 卡片
 * 展示凭据状态、登录/登出入口与模型发现
 */
import { LoginOutlined, LogoutOutlined, ReloadOutlined } from '@ant-design/icons';
import { Button } from '../../ui/button';
import type { ModelAccountView } from '../../../apis/modelAccount';
import type { ModelAccountTranslate } from './modelAccountMessages';

/* Provider 操作类型 */
export type ProviderBusyAction = 'login' | 'discover' | 'logout';

/* 判断是否支持 OAuth 登录 */
function hasOAuth(authModes: string[]): boolean {
  return authModes.some((mode) => mode.startsWith('oauth'));
}

/* 凭据状态徽标样式 */
function credentialClass(status: ModelAccountView['credential']['status']): string {
  return status === 'ready' ? 'text-primary' : 'text-destructive';
}

/* 凭据状态文案 */
function credentialLabel(
  translate: ModelAccountTranslate,
  status: ModelAccountView['credential']['status'],
): string {
  return status === 'ready' ? translate('credentialReady') : translate('credentialMissing');
}

/* 判断指定操作是否正在执行 */
function isActionBusy(
  busy: boolean,
  activeAction: ProviderBusyAction | null | undefined,
  action: ProviderBusyAction,
): boolean {
  if (!busy) {
    return false;
  }
  return activeAction === null || activeAction === undefined || activeAction === action;
}

/* 单个 Provider 卡片属性 */
export interface ModelAccountProviderCardProps {
  /* Provider 视图 */
  provider: ModelAccountView;
  /* 是否执行中 */
  busy: boolean;
  /* 是否有任一 Provider 正在执行（全局禁用） */
  globalBusy?: boolean;
  /* 正在执行的操作类型 */
  activeAction?: ProviderBusyAction | null;
  /* 操作提示 */
  message?: string;
  /* 翻译函数 */
  translate: ModelAccountTranslate;
  /* 登录入口 */
  onLogin: (providerId: string) => void;
  /* 模型发现 */
  onDiscover: (providerId: string) => void;
  /* 登出入口 */
  onLogout?: (providerId: string) => void;
}

/* 单个 Provider 卡片 */
export function ModelAccountProviderCard({
  provider,
  busy,
  globalBusy = false,
  activeAction,
  message,
  translate,
  onLogin,
  onDiscover,
  onLogout,
}: ModelAccountProviderCardProps) {
  /* 是否展示登出：仅 OAuth 且已就绪 */
  const canLogout =
    Boolean(onLogout) &&
    hasOAuth(provider.authModes) &&
    provider.credential.status === 'ready';
  /* 登录是否执行中 */
  const loginBusy = isActionBusy(busy, activeAction, 'login');
  /* 登出是否执行中 */
  const logoutBusy = isActionBusy(busy, activeAction, 'logout');
  /* 模型发现是否执行中 */
  const discoverBusy =
    isActionBusy(busy, activeAction, 'discover') && provider.discoveryStatus === 'ready';

  return (
    <article
      className="p-4 rounded-2xl border border-border bg-card min-w-0"
      aria-label={translate('cardLabel', { name: provider.name })}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2 min-w-0">
            <h3
              className="text-[15px] font-semibold text-foreground truncate"
              title={provider.name}
            >
              {provider.name}
            </h3>
            <span className="text-[11px] px-2 py-0.5 rounded-full bg-muted text-muted-foreground shrink-0">
              {provider.apiProtocol}
            </span>
          </div>
          <p
            className="text-[12px] text-muted-foreground mt-1 truncate"
            title={provider.baseUrl || undefined}
          >
            {provider.baseUrl || translate('endpointMissing')}
          </p>
        </div>
        <span
          className={`text-[12px] font-medium shrink-0 whitespace-nowrap ${credentialClass(provider.credential.status)}`}
        >
          {credentialLabel(translate, provider.credential.status)}
        </span>
      </div>

      <p className="text-[12px] text-foreground/70 mt-2 break-words">{provider.loginHint}</p>
      <p className="text-[12px] text-muted-foreground mt-1 break-words">
        {provider.credential.maskedCredential
          ? translate('credentialLine', {
              source: provider.credential.source === 'oauth' ? 'OAuth' : 'API Key',
              value: provider.credential.maskedCredential,
            })
          : provider.credential.message}
      </p>

      <div className="flex items-center gap-2 mt-3">
        {hasOAuth(provider.authModes) ? (
          <Button
            variant="outline"
            size="sm"
            loading={loginBusy}
            disabled={globalBusy || busy}
            aria-label={translate('loginFor', { name: provider.name })}
            onClick={() => onLogin(provider.id)}
          >
            {!loginBusy ? <LoginOutlined className="mr-1" aria-hidden /> : null}
            {translate('login')}
          </Button>
        ) : null}
        {canLogout && onLogout ? (
          <Button
            variant="ghost"
            size="sm"
            loading={logoutBusy}
            disabled={globalBusy || busy}
            title={translate('logoutFor', { name: provider.name })}
            aria-label={translate('logoutFor', { name: provider.name })}
            onClick={() => onLogout(provider.id)}
          >
            {!logoutBusy ? <LogoutOutlined aria-hidden /> : null}
          </Button>
        ) : null}
        <Button
          variant="outline"
          size="sm"
          loading={discoverBusy}
          disabled={globalBusy || busy || provider.discoveryStatus !== 'ready'}
          aria-label={translate('refreshModelsFor', { name: provider.name })}
          onClick={() => onDiscover(provider.id)}
        >
          {!discoverBusy ? <ReloadOutlined className="mr-1" aria-hidden /> : null}
          {translate('refreshModels')}
        </Button>
      </div>

      {provider.discoveryStatus !== 'ready' ? (
        <p className="text-[12px] text-muted-foreground mt-2 break-words">
          {translate('discoverUnavailable', {
            reason: provider.discoveryReason || translate('unknown'),
          })}
        </p>
      ) : null}

      <div className="flex flex-wrap gap-1.5 mt-3 min-w-0">
        {provider.models.length > 0 ? (
          provider.models.map((model) => (
            <span
              key={model.id}
              className="text-[12px] px-2 py-0.5 rounded-md bg-muted text-foreground max-w-full break-words"
              title={model.name}
            >
              {model.name}
            </span>
          ))
        ) : (
          <span className="text-[12px] text-muted-foreground">{translate('noModels')}</span>
        )}
      </div>

      {message ? (
        <p className="text-[12px] text-muted-foreground mt-2 break-words" role="status" aria-live="polite">
          {message}
        </p>
      ) : null}
    </article>
  );
}
