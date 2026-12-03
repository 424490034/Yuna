/**
 * Model account 账户/目录容器
 * 通过 useRequest 调用 nodeServer POST，组合展示视图
 */
import { useCallback, useMemo, useState } from 'react';
import {
  useModelAccountDiscover,
  useModelAccountLogin,
  useModelAccountList,
  type ModelAccountModelView,
} from '../../../apis/modelAccount';
import { ModelAccountPanelView } from './ModelAccountPanelView';
import {
  createModelAccountTranslate,
  detectModelAccountLocale,
} from './modelAccountMessages';

/* 读取错误信息文本 */
function readErrorMessage(error: unknown): string | null {
  if (!error) {
    return null;
  }
  if (error instanceof Error && error.message) {
    return error.message;
  }
  return String(error);
}

/* Model account 账户/目录容器 */
export function ModelAccountPanel() {
  /* 面板语言 */
  const locale = useMemo(() => detectModelAccountLocale(), []);
  /* 面板文案 */
  const translate = useMemo(() => createModelAccountTranslate(locale), [locale]);
  const [listRes] = useModelAccountList();
  const [, discoverFetch] = useModelAccountDiscover();
  const [, loginFetch] = useModelAccountLogin();
  const [discovered, setDiscovered] = useState<
    Readonly<Record<string, ModelAccountModelView[]>>
  >({});
  const [messageByProvider, setMessageByProvider] = useState<
    Readonly<Record<string, string>>
  >({});
  const [busyProviderId, setBusyProviderId] = useState<string | null>(null);

  /* 写入单个 Provider 的操作提示 */
  const setMessage = useCallback((providerId: string, message: string) => {
    setMessageByProvider((prev) => ({ ...prev, [providerId]: message }));
  }, []);

  /* 合并列表视图与已发现的模型目录 */
  const providers = useMemo(() => {
    const items = listRes.data?.providers ?? [];
    return items.map((provider) => {
      const models = discovered[provider.id];
      return models ? { ...provider, models } : provider;
    });
  }, [listRes.data, discovered]);

  /* 列表错误状态 */
  const error = useMemo(() => {
    const requestError = readErrorMessage(listRes.error);
    if (requestError) {
      return requestError;
    }
    return listRes.data && listRes.data.success === false
      ? listRes.data.error ?? translate('loadFailed')
      : null;
  }, [listRes.error, listRes.data, translate]);

  /* 登录入口：调用 RPC 并回显跳过/就绪提示 */
  const handleLogin = useCallback(
    async (providerId: string) => {
      setBusyProviderId(providerId);
      try {
        const response = await loginFetch({
          data: { action: 'login', providerId },
        });
        const body = response.data;
        const text =
          body?.message ||
          body?.error ||
          (body?.alreadyConfigured
            ? translate('credentialReady')
            : translate('loginIncomplete'));
        setMessage(providerId, text);
      } catch (err) {
        setMessage(
          providerId,
          translate('loginFailed', {
            error: readErrorMessage(err) ?? translate('unknown'),
          }),
        );
      } finally {
        setBusyProviderId(null);
      }
    },
    [loginFetch, setMessage, translate],
  );

  /* 模型发现：成功后覆盖该 Provider 的模型目录 */
  const handleDiscover = useCallback(
    async (providerId: string) => {
      setBusyProviderId(providerId);
      try {
        const response = await discoverFetch({
          data: { action: 'discover', providerId },
        });
        const body = response.data;
        if (body?.status === 'ok' && body.models) {
          setDiscovered((prev) => ({ ...prev, [providerId]: body.models ?? [] }));
          setMessage(
            providerId,
            translate('discoverSuccess', { count: body.models.length }),
          );
        } else {
          setMessage(
            providerId,
            body?.message || body?.error || translate('discoverIncomplete'),
          );
        }
      } catch (err) {
        setMessage(
          providerId,
          translate('discoverFailed', {
            error: readErrorMessage(err) ?? translate('unknown'),
          }),
        );
      } finally {
        setBusyProviderId(null);
      }
    },
    [discoverFetch, setMessage, translate],
  );

  return (
    <ModelAccountPanelView
      providers={providers}
      loading={listRes.loading}
      error={error}
      messageByProvider={messageByProvider}
      busyProviderId={busyProviderId}
      locale={locale}
      onLogin={handleLogin}
      onDiscover={handleDiscover}
    />
  );
}
