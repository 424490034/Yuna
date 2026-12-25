/**
 * vast.ai 账户 hook：状态、密钥、实例、租用、附着、优惠搜索与机器名单。
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import type {
  MachineLists,
  OfferFilter,
  RemoteOffer,
  VastInstance,
  VastStatus,
} from '../../../../../../../shared/localLlm/remote';
import { DEFAULT_OFFER_FILTER } from '../../../../../../../shared/localLlm/remote';
import { localLlmApi } from '../apis/localLlmApi';
import { useLocalLlmT } from '../i18n/useLocalLlmT';

// hook 依赖
interface VastAccountDeps {
  setMessage: (message: string | null) => void;
}

// vast.ai 账户状态与动作
export function useVastAccount(deps: VastAccountDeps) {
  const { setMessage } = deps;
  // 翻译函数
  const t = useLocalLlmT();
  // 状态
  const [status, setStatus] = useState<VastStatus | null>(null);
  // 密钥输入
  const [keyInput, setKeyInput] = useState('');
  // 实例
  const [instances, setInstances] = useState<VastInstance[]>([]);
  // 优惠
  const [offers, setOffers] = useState<RemoteOffer[] | null>(null);
  // 隐藏数
  const [hiddenCount, setHiddenCount] = useState(0);
  // 筛选
  const [filter, setFilter] = useState<OfferFilter>(DEFAULT_OFFER_FILTER);
  // 机器列表
  const [machines, setMachines] = useState<MachineLists | null>(null);
  // 忙碌
  const [busy, setBusy] = useState(false);
  // 租用名单
  const [rentals, setRentals] = useState<{ app: number[]; attached: number[] }>({ app: [], attached: [] });
  // 租用中
  const [renting, setRenting] = useState<number | null>(null);
  // 标记请求中（防重复点击）
  const [marking, setMarking] = useState<string | null>(null);
  // 附着操作请求中
  const [attaching, setAttaching] = useState(false);
  // 页面数据刷新中
  const [pageLoading, setPageLoading] = useState(false);
  // 页面刷新互斥引用（避免 useCallback 依赖 pageLoading 形成死循环）
  const pageLoadingRef = useRef(false);

  // 读取状态与机器列表
  const refresh = useCallback(async () => {
    if (pageLoadingRef.current) return;
    pageLoadingRef.current = true;
    setPageLoading(true);
    try {
      setStatus(await localLlmApi.vastStatus());
      setMachines(await localLlmApi.vastMachines());
      setRentals(await localLlmApi.vastRentals());
    } catch {
      setMessage(t('llm.无法读取 vast.ai 状态'));
    } finally {
      pageLoadingRef.current = false;
      setPageLoading(false);
    }
  }, [setMessage, t]);

  // 保存密钥
  const saveKey = useCallback(async () => {
    if (busy) return;
    setBusy(true);
    try {
      setStatus(await localLlmApi.vastSetKey(keyInput.trim()));
      setKeyInput('');
      setMessage(t('llm.密钥已保存'));
    } catch {
      setMessage(t('llm.密钥无效或无法连接 vast.ai'));
    } finally {
      setBusy(false);
    }
  }, [busy, keyInput, setMessage, t]);

  // 读取实例
  const loadInstances = useCallback(async () => {
    if (busy) return;
    setBusy(true);
    try {
      setInstances(await localLlmApi.vastInstances());
      setMessage(null);
    } catch {
      setMessage(t('llm.读取实例失败'));
    } finally {
      setBusy(false);
    }
  }, [busy, setMessage, t]);

  // 实例操作
  const act = useCallback(
    async (id: number, action: 'start' | 'stop' | 'destroy') => {
      if (busy) return;
      setBusy(true);
      try {
        await localLlmApi.vastInstanceAction(id, action);
        setInstances(await localLlmApi.vastInstances());
      } catch {
        setMessage(t('llm.操作失败'));
      } finally {
        setBusy(false);
      }
    },
    [busy, setMessage, t],
  );

  // 租下一台优惠实例
  const rentOffer = useCallback(
    async (offerId: number) => {
      if (renting !== null) return;
      setRenting(offerId);
      try {
        const result = await localLlmApi.vastRent(offerId, filter.diskGb, `yuna-${Date.now().toString(36)}`);
        setMessage(t('llm.已租下实例 {{p0}}（需自行配置运行环境）', { p0: result.contractId }));
        setRentals(await localLlmApi.vastRentals());
        setInstances(await localLlmApi.vastInstances());
      } catch {
        setMessage(t('llm.租用失败（检查余额与优惠是否仍在）'));
      } finally {
        setRenting(null);
      }
    },
    [filter.diskGb, renting, setMessage, t],
  );

  // 附着 / 停止使用实例
  const toggleAttach = useCallback(
    async (instanceId: number, attached: boolean) => {
      if (attaching) return;
      setAttaching(true);
      try {
        setRentals(
          attached
            ? await localLlmApi.vastAttach(instanceId)
            : await localLlmApi.vastDetach(instanceId),
        );
      } catch {
        setMessage(t('llm.操作失败'));
      } finally {
        setAttaching(false);
      }
    },
    [attaching, setMessage, t],
  );

  // 搜索优惠
  const search = useCallback(async () => {
    if (busy) return;
    setBusy(true);
    try {
      const result = await localLlmApi.vastOffers(filter);
      setOffers(result.offers);
      setHiddenCount(result.hidden.length);
      setMessage(result.ignoreError ?? null);
    } catch {
      setMessage(t('llm.搜索失败（检查 API key）'));
    } finally {
      setBusy(false);
    }
  }, [busy, filter, setMessage, t]);

  // 标记 / 取消机器
  const mark = useCallback(
    async (kind: 'ignore' | 'favorite', machineId: number, unmark: boolean) => {
      if (marking !== null) return;
      setMarking(`${kind}:${machineId}`);
      try {
        const next = unmark
          ? await localLlmApi.vastUnmarkMachine(kind, machineId)
          : await localLlmApi.vastMarkMachine(kind, {
              machineId,
              note: '',
              gpu: '',
              hostId: null,
              dph: null,
            });
        setMachines(next);
      } catch {
        setMessage(t('llm.标记失败'));
      } finally {
        setMarking(null);
      }
    },
    [marking, setMessage, t],
  );

  // 首次挂载读取
  useEffect(() => {
    void refresh();
  }, [refresh]);

  return {
    status,
    keyInput,
    setKeyInput,
    instances,
    offers,
    hiddenCount,
    filter,
    setFilter,
    machines,
    busy,
    rentals,
    renting,
    marking,
    attaching,
    pageLoading,
    refresh,
    saveKey,
    loadInstances,
    act,
    rentOffer,
    toggleAttach,
    search,
    mark,
  };
}
