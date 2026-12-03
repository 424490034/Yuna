/**
 * Model account 账户/目录展示视图
 * 纯展示组件：账户列表、凭据状态、登录/登出入口、模型目录与错误提示
 */
import { useMemo } from 'react';
import { LoadingOutlined } from '@ant-design/icons';
import type { ModelAccountView } from '../../../apis/modelAccount';
import {
  ModelAccountProviderCard,
  type ProviderBusyAction,
} from './ModelAccountProviderCard';
import {
  createModelAccountTranslate,
  type ModelAccountLocale,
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
  /* 正在执行的操作类型（缺省按任一操作处理） */
  busyAction?: ProviderBusyAction | null;
  /* 是否有任一 Provider 正在执行（全局禁用其余操作） */
  globalBusy?: boolean;
  /* 登录入口回调 */
  onLogin: (providerId: string) => void;
  /* 模型发现回调 */
  onDiscover: (providerId: string) => void;
  /* 登出入口回调（缺省不展示登出按钮） */
  onLogout?: (providerId: string) => void;
  /* 面板语言（缺省简体中文） */
  locale?: ModelAccountLocale;
}

/* Model account 账户/目录展示视图 */
export function ModelAccountPanelView({
  providers,
  loading,
  error,
  messageByProvider,
  busyProviderId,
  busyAction,
  globalBusy = false,
  onLogin,
  onDiscover,
  onLogout,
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
              <ModelAccountProviderCard
                provider={provider}
                busy={busyProviderId === provider.id}
                globalBusy={globalBusy}
                activeAction={busyProviderId === provider.id ? busyAction : null}
                message={messageByProvider[provider.id]}
                translate={translate}
                onLogin={onLogin}
                onDiscover={onDiscover}
                onLogout={onLogout}
              />
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
