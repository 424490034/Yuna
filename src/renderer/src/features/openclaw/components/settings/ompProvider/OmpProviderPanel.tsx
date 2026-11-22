/**
 * OMP Provider 账户/目录容器
 * 通过 useRequest 调用 nodeServer POST，组合展示视图
 */
import { useCallback, useMemo, useState } from 'react';
import {
  useOmpProviderDiscover,
  useOmpProviderLogin,
  useOmpProviderList,
  type OmpProviderModelView,
} from '../../../apis/ompProvider';
import { OmpProviderPanelView } from './OmpProviderPanelView';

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

/* OMP Provider 账户/目录容器 */
export function OmpProviderPanel() {
  const [listRes] = useOmpProviderList();
  const [, discoverFetch] = useOmpProviderDiscover();
  const [, loginFetch] = useOmpProviderLogin();
  const [discovered, setDiscovered] = useState<
    Readonly<Record<string, OmpProviderModelView[]>>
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
      ? listRes.data.error ?? '加载 OMP 提供商失败'
      : null;
  }, [listRes.error, listRes.data]);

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
          (body?.alreadyConfigured ? '凭据已就绪' : '登录未完成');
        setMessage(providerId, text);
      } catch (err) {
        setMessage(providerId, `登录失败：${readErrorMessage(err) ?? '未知错误'}`);
      } finally {
        setBusyProviderId(null);
      }
    },
    [loginFetch, setMessage],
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
          setMessage(providerId, `已发现 ${body.models.length} 个模型`);
        } else {
          setMessage(
            providerId,
            body?.message || body?.error || '模型发现未完成',
          );
        }
      } catch (err) {
        setMessage(
          providerId,
          `模型发现失败：${readErrorMessage(err) ?? '未知错误'}`,
        );
      } finally {
        setBusyProviderId(null);
      }
    },
    [discoverFetch, setMessage],
  );

  return (
    <OmpProviderPanelView
      providers={providers}
      loading={listRes.loading}
      error={error}
      messageByProvider={messageByProvider}
      busyProviderId={busyProviderId}
      onLogin={handleLogin}
      onDiscover={handleDiscover}
    />
  );
}
