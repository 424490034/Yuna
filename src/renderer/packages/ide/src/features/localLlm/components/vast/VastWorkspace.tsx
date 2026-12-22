/**
 * vast.ai 面板：密钥与余额、实例列表与开关 / 销毁、优惠搜索、忽略 / 收藏机器。
 */
import { useCallback, useEffect, useState } from 'react';
import type { ReactElement } from 'react';
import { Button, Input } from 'antd';
import type {
  MachineLists,
  OfferFilter,
  RemoteOffer,
  VastInstance,
  VastStatus,
} from '../../../../../../../../shared/localLlm/remote';
import { DEFAULT_OFFER_FILTER } from '../../../../../../../../shared/localLlm/remote';
import { localLlmApi } from '../../apis/localLlmApi';
import { Wrap, Column, Title, Card, Row, Hint } from './vastWorkspaceStyled';
import { VastInstancesCard } from './VastInstancesCard';
import { VastOffersCard } from './VastOffersCard';
import { useVastRemoteOps } from '../../hooks/useVastRemoteOps';

// vast.ai 面板
export function VastWorkspace(): ReactElement {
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
  // 提示
  const [message, setMessage] = useState<string | null>(null);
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
  // 实例远程操作（探测 / 任务 / 隧道 / 模型文件）
  const {
    opInstanceId,
    setOpInstanceId,
    modelPath,
    setModelPath,
    opPort,
    setOpPort,
    ops,
    tunnels,
    tunnelBusy,
    repo,
    setRepo,
    localPath,
    setLocalPath,
    modelFiles,
    filesBusy,
    probing,
    probes,
    loadModelFiles,
    downloadModel,
    loadTunnels,
    openTunnel,
    closeTunnel,
    runOp,
    uploadLocal,
    probeInstance,
    forgetHostkey,
  } = useVastRemoteOps({ setMessage });

  // 读取状态与机器列表
  const refresh = useCallback(async () => {
    if (pageLoading) return;
    setPageLoading(true);
    try {
      setStatus(await localLlmApi.vastStatus());
      setMachines(await localLlmApi.vastMachines());
      setRentals(await localLlmApi.vastRentals());
    } catch {
      setMessage('无法读取 vast.ai 状态');
    } finally {
      setPageLoading(false);
    }
  }, [pageLoading]);

  // 租下一台优惠实例
  const rentOffer = useCallback(
    async (offerId: number) => {
      if (renting !== null) return;
      setRenting(offerId);
      try {
        const result = await localLlmApi.vastRent(offerId, filter.diskGb, `yuna-${Date.now().toString(36)}`);
        setMessage(`已租下实例 ${result.contractId}（需自行配置运行环境）`);
        setRentals(await localLlmApi.vastRentals());
        setInstances(await localLlmApi.vastInstances());
      } catch {
        setMessage('租用失败（检查余额与优惠是否仍在）');
      } finally {
        setRenting(null);
      }
    },
    [filter.diskGb, renting],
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
        setMessage('操作失败');
      } finally {
        setAttaching(false);
      }
    },
    [attaching],
  );

  useEffect(() => {
    void refresh();
    void loadTunnels();
  }, [refresh, loadTunnels]);

  // 保存密钥
  const saveKey = useCallback(async () => {
    if (busy) return;
    setBusy(true);
    try {
      setStatus(await localLlmApi.vastSetKey(keyInput.trim()));
      setKeyInput('');
      setMessage('密钥已保存');
    } catch {
      setMessage('密钥无效或无法连接 vast.ai');
    } finally {
      setBusy(false);
    }
  }, [busy, keyInput]);

  // 读取实例
  const loadInstances = useCallback(async () => {
    if (busy) return;
    setBusy(true);
    try {
      setInstances(await localLlmApi.vastInstances());
      setMessage(null);
    } catch {
      setMessage('读取实例失败');
    } finally {
      setBusy(false);
    }
  }, [busy]);

  // 实例操作
  const act = useCallback(
    async (id: number, action: 'start' | 'stop' | 'destroy') => {
      if (busy) return;
      setBusy(true);
      try {
        await localLlmApi.vastInstanceAction(id, action);
        setInstances(await localLlmApi.vastInstances());
      } catch {
        setMessage('操作失败');
      } finally {
        setBusy(false);
      }
    },
    [busy],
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
      setMessage('搜索失败（检查 API key）');
    } finally {
      setBusy(false);
    }
  }, [busy, filter]);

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
        setMessage('标记失败');
      } finally {
        setMarking(null);
      }
    },
    [marking],
  );

  const ignored = new Set((machines?.ignored ?? []).map((m) => m.machineId));
  const favorites = new Set((machines?.favorites ?? []).map((m) => m.machineId));

  return (
    <Wrap>
      <Column>
        <Title>vast.ai</Title>
        <Hint>管理 vast.ai 账户的实例与机器列表。租用的实例需自行配置运行环境。</Hint>
        {message ? <Hint>{message}</Hint> : null}
        <Card>
          <Row>
            <strong>API 密钥</strong>
            <Hint>
              {status?.keySaved
                ? `已配置（${status.keySource ?? ''}）${status.credit !== null ? ` · 余额 $${status.credit}` : ''}`
                : '未配置'}
            </Hint>
            <Button size="small" loading={pageLoading} disabled={pageLoading} onClick={() => void refresh()}>
              刷新
            </Button>
          </Row>
          {status?.error ? <Hint>{status.error}</Hint> : null}
          <Row>
            <Input.Password
              value={keyInput}
              placeholder="vast.ai API key（留空保存 = 清除应用内密钥）"
              onChange={(event) => setKeyInput(event.target.value)}
            />
            <Button size="small" type="primary" loading={busy} disabled={busy} onClick={() => void saveKey()}>
              保存密钥
            </Button>
          </Row>
        </Card>
        <VastInstancesCard
          instances={instances}
          busy={busy}
          pageLoading={pageLoading}
          opInstanceId={opInstanceId}
          modelPath={modelPath}
          opPort={opPort}
          repo={repo}
          localPath={localPath}
          modelFiles={modelFiles}
          ops={ops}
          tunnels={tunnels}
          rentals={rentals}
          attaching={attaching}
          tunnelBusy={tunnelBusy}
          filesBusy={filesBusy}
          probing={probing}
          probes={probes}
          onSetOpInstance={(value) => setOpInstanceId(value)}
          onSetModelPath={(value) => setModelPath(value)}
          onSetOpPort={(value) => setOpPort(value)}
          onSetRepo={(value) => setRepo(value)}
          onSetLocalPath={(value) => setLocalPath(value)}
          onRunOp={(kind) => void runOp(kind)}
          onDownload={() => void downloadModel()}
          onUpload={() => void uploadLocal()}
          onListFiles={() => void loadModelFiles()}
          onOpenTunnel={() => void openTunnel()}
          onCloseTunnel={(key) => void closeTunnel(key)}
          onProbe={(id) => void probeInstance(id)}
          onToggleAttach={(id, attach) => void toggleAttach(id, attach)}
          onForgetHostkey={(id) => void forgetHostkey(id)}
          onAct={(id, action) => void act(id, action)}
          onLoadInstances={() => void loadInstances()}
          onRefresh={() => void refresh()}
        />
        <VastOffersCard
          filter={filter}
          onFilter={(patch) => setFilter((previous) => ({ ...previous, ...patch }))}
          busy={busy}
          onSearch={() => void search()}
          offers={offers}
          hiddenCount={hiddenCount}
          renting={renting}
          marking={marking}
          ignored={ignored}
          favorites={favorites}
          machines={machines}
          onRent={(id) => void rentOffer(id)}
          onMark={(kind, machineId, unmark) => void mark(kind, machineId, unmark)}
        />
      </Column>
    </Wrap>
  );
}
