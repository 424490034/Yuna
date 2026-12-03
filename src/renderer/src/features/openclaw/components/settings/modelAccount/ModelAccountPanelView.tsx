/**
 * Model account 账户/目录展示视图
 * 纯展示组件：账户列表、凭据状态、登录入口、模型目录与错误提示
 */
import { useMemo } from 'react';
import { LoadingOutlined, LoginOutlined, ReloadOutlined } from '@ant-design/icons';
import { Button } from '../../ui/button';
import type { ModelAccountView } from '../../../apis/modelAccount';
import {
  createModelAccountTranslate,
  type ModelAccountLocale,
  type ModelAccountTranslate,
} from './modelAccountMessages';

/* 视图入参 */
export interface ModelAccountPanelViewProps {
  /* Provider 账户/目录列表 */
  providers: ModelAccountView[];
  /* 列表加载态 */
  loading: boolean;
  /* 列表错误信息 */
  error: string | null;
  /* 每个 Provider 的最近操作提示 */
  messageByProvider: Readonly<Record<string, string>>;
  /* 正在执行操作的 Provider 标识 */
  busyProviderId: string | null;
  /* 登录入口回调 */
  onLogin: (providerId: string) => void;
  /* 模型发现回调 */
  onDiscover: (providerId: string) => void;
  /* 面板语言（缺省简体中文） */
  locale?: ModelAccountLocale;
}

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

/* 单个 Provider 卡片属性 */
interface ProviderCardProps {
  /* Provider 视图 */
  provider: ModelAccountView;
  /* 是否执行中 */
  busy: boolean;
  /* 操作提示 */
  message?: string;
  /* 翻译函数 */
  translate: ModelAccountTranslate;
  /* 登录入口 */
  onLogin: (providerId: string) => void;
  /* 模型发现 */
  onDiscover: (providerId: string) => void;
}

/* 单个 Provider 卡片 */
function ProviderCard({
  provider,
  busy,
  message,
  translate,
  onLogin,
  onDiscover,
}: ProviderCardProps) {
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
            loading={busy}
            disabled={busy}
            aria-label={translate('loginFor', { name: provider.name })}
            onClick={() => onLogin(provider.id)}
          >
            {!busy ? <LoginOutlined className="mr-1" aria-hidden /> : null}
            {translate('login')}
          </Button>
        ) : null}
        <Button
          variant="outline"
          size="sm"
          loading={busy && provider.discoveryStatus === 'ready'}
          disabled={busy || provider.discoveryStatus !== 'ready'}
          aria-label={translate('refreshModelsFor', { name: provider.name })}
          onClick={() => onDiscover(provider.id)}
        >
          {!(busy && provider.discoveryStatus === 'ready') ? (
            <ReloadOutlined className="mr-1" aria-hidden />
          ) : null}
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

/* Model account 账户/目录展示视图 */
export function ModelAccountPanelView({
  providers,
  loading,
  error,
  messageByProvider,
  busyProviderId,
  onLogin,
  onDiscover,
  locale = 'zh-CN',
}: ModelAccountPanelViewProps) {
  /* 翻译函数 */
  const translate = useMemo(() => createModelAccountTranslate(locale), [locale]);
  /* 标题 id */
  const titleId = 'model-account-panel-title';

  return (
    <section className="space-y-4" aria-labelledby={titleId} aria-busy={loading}>
      <div>
        <h2
          id={titleId}
          className="text-3xl font-serif text-foreground font-normal tracking-tight"
        >
          {translate('title')}
        </h2>
        <p className="text-[14px] text-muted-foreground mt-2">
          {translate('description')}
        </p>
      </div>

      {loading ? (
        <div
          role="status"
          aria-live="polite"
          className="flex items-center justify-center py-10 text-muted-foreground bg-muted rounded-2xl border border-dashed border-border"
        >
          <LoadingOutlined className="animate-spin mr-2" aria-hidden />
          {translate('loading')}
        </div>
      ) : error ? (
        <div
          role="alert"
          className="py-6 px-4 rounded-2xl border border-border bg-card text-[13px] text-destructive break-words"
        >
          {error}
        </div>
      ) : providers.length === 0 ? (
        <div
          role="status"
          className="py-10 text-center text-[13px] text-muted-foreground bg-muted rounded-2xl border border-dashed border-border"
        >
          {translate('empty')}
        </div>
      ) : (
        <ul className="list-none space-y-3 m-0 p-0" aria-label={translate('listLabel')}>
          {providers.map((provider) => (
            <li key={provider.id}>
              <ProviderCard
                provider={provider}
                busy={busyProviderId === provider.id}
                message={messageByProvider[provider.id]}
                translate={translate}
                onLogin={onLogin}
                onDiscover={onDiscover}
              />
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
