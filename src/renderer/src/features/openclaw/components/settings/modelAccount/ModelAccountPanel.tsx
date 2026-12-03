/**
 * Model account 账户/目录容器
 * 通过 useRequest 调用 nodeServer POST，组合展示视图
 */
import { useCallback, useMemo, useRef, useState } from 'react';
import {
  useModelAccountDiscover,
  useModelAccountLogin,
  useModelAccountList,
  useModelAccountLogout,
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
  const [listRes, refetchList] = useModelAccountList();
  const [, discoverFetch] = useModelAccountDiscover();
  const [, loginFetch] = useModelAccountLogin();
  const [, logoutFetch] = useModelAccountLogout();
  const [discovered, setDiscovered] = useState<
    Readonly<Record<string, ModelAccountModelView[]>>
  >({});
  const [messageByProvider, setMessageByProvider] = useState<
    Readonly<Record<string, string>>
  >({});
  const [busyProviderId, setBusyProviderId] = useState<string | null>(null);
  const [busyAction, setBusyAction] = useState<
    'login' | 'discover' | 'logout' | null
  >(null);
  /* 同步在途标记：防止同一轮事件内重复触发 */
  const inFlightRef = useRef(false);

  /* 写入单个 Provider 的操作提示 */
  const setMessage = useCallback((providerId: string, message: string) => {
    setMessageByProvider((prev) => ({ ...prev, [providerId]: message }));
  }, []);

  /* 进入执行态（登录/登出/发现全局互斥，重复触发直接忽略） */
  const beginBusy = useCallback(
    (providerId: string, action: 'login' | 'discover' | 'logout'): boolean => {
      if (inFlightRef.current) {
        return false;
      }
      inFlightRef.current = true;
      setBusyProviderId(providerId);
      setBusyAction(action);
      return true;
    },
    [],
  );

  /* 退出执行态 */
  const endBusy = useCallback(() => {
    inFlightRef.current = false;
    setBusyProviderId(null);
    setBusyAction(null);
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
      if (!beginBusy(providerId, 'login')) {
        return;
      }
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
        // info 登录成功后刷新列表，让凭据状态立即反映到 UI
        if (body?.success) {
          void refetchList().catch(() => undefined);
        }
      } catch (err) {
        setMessage(
          providerId,
          translate('loginFailed', {
            error: readErrorMessage(err) ?? translate('unknown'),
          }),
        );
      } finally {
        endBusy();
      }
    },
    [beginBusy, endBusy, loginFetch, refetchList, setMessage, translate],
  );

  /* 登出入口：调用 RPC 移除本地凭据并刷新列表 */
  const handleLogout = useCallback(
    async (providerId: string) => {
      if (!beginBusy(providerId, 'logout')) {
        return;
      }
      try {
        const response = await logoutFetch({
          data: { action: 'logout', providerId },
        });
        const body = response.data;
        const text =
          body?.message ||
          body?.error ||
          (body?.removed
            ? translate('logoutSuccess')
            : translate('logoutIncomplete'));
        setMessage(providerId, text);
        if (body?.success) {
          void refetchList().catch(() => undefined);
        }
      } catch (err) {
        setMessage(
          providerId,
          translate('logoutFailed', {
            error: readErrorMessage(err) ?? translate('unknown'),
          }),
        );
      } finally {
        endBusy();
      }
    },
    [beginBusy, endBusy, logoutFetch, refetchList, setMessage, translate],
  );

  /* 模型发现：成功后覆盖该 Provider 的模型目录 */
  const handleDiscover = useCallback(
    async (providerId: string) => {
      if (!beginBusy(providerId, 'discover')) {
        return;
      }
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
        endBusy();
      }
    },
    [beginBusy, discoverFetch, endBusy, setMessage, translate],
  );

  return (
    <ModelAccountPanelView
      providers={providers}
      loading={listRes.loading}
      error={error}
      messageByProvider={messageByProvider}
      busyProviderId={busyProviderId}
      busyAction={busyAction}
      globalBusy={busyProviderId !== null}
      locale={locale}
      onLogin={handleLogin}
      onDiscover={handleDiscover}
      onLogout={handleLogout}
    />
  );
}
