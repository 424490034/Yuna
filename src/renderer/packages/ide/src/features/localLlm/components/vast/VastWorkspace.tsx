/**
 * vast.ai 面板：密钥与余额、实例列表与开关 / 销毁、优惠搜索、忽略 / 收藏机器。
 */
import { useCallback, useEffect, useState } from 'react';
import type { ReactElement } from 'react';
import { Button, Input, InputNumber, Select } from 'antd';
import styled from 'styled-components';
import type {
  MachineLists,
  OfferFilter,
  OfferSort,
  RemoteOffer,
  VastInstance,
  VastStatus,
} from '../../../../../../../../shared/localLlm/remote';
import { DEFAULT_OFFER_FILTER, OFFER_SORTS } from '../../../../../../../../shared/localLlm/remote';
import type { RemoteOpState } from '../../../../../../../../shared/localLlm/remoteOps';
import type { RemoteTunnelInfo } from '../../../../../../../../shared/localLlm/remoteTunnels';
import { localLlmTheme as theme } from '../../theme/localLlmTheme';
import { localLlmApi } from '../../apis/localLlmApi';

// 页面
const Wrap = styled.div`
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 24px;
`;

// 居中列
const Column = styled.div`
  max-width: 860px;
  margin: 0 auto;
  display: flex;
  flex-direction: column;
  gap: 14px;
`;

// 标题
const Title = styled.h1`
  margin: 0;
  font-size: var(--void-font-size-lg);
  font-weight: var(--void-font-weight-semibold);
  color: ${theme.textPrimary};
`;

// 卡片
const Card = styled.section`
  border: 1px solid ${theme.borderSoft};
  border-radius: var(--void-radius-md);
  background: ${theme.panel};
  padding: 12px 14px;
  display: flex;
  flex-direction: column;
  gap: 8px;
`;

// 行
const Row = styled.div`
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
`;

// 提示
const Hint = styled.div`
  color: ${theme.textMuted};
  font-size: var(--void-font-size-xs);
  line-height: 1.6;
`;

// 固定宽度的选择器容器
const SelectWidth = styled.div`
  width: 200px;
`;

// 操作输出块
const OpsOutput = styled.pre`
  margin: 4px 0 8px;
  padding: 8px;
  border: 1px solid ${theme.borderSoft};
  border-radius: var(--void-radius-sm);
  background: ${theme.panel};
  color: ${theme.textSecondary};
  font-size: var(--void-font-size-xs);
  max-height: 180px;
  overflow-y: auto;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
`;

// 机器行
const ItemRow = styled.div`
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
  padding: 4px 0;
  border-bottom: 1px solid ${theme.borderSoft};
  font-size: var(--void-font-size-xs);
  color: ${theme.textPrimary};
`;

// 名称
const Name = styled.span`
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
`;

// 排序选项文案
const SORT_LABELS: Record<OfferSort, string> = {
  price: '价格从低到高',
  value: '性价比（DLPerf / $）',
  vram: '显存从大到小',
  reliability: '可靠性优先',
  down: '下行带宽优先',
};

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
  // 探测中的实例
  const [probing, setProbing] = useState<number | null>(null);
  // 探测结果（含失败信息）
  const [probes, setProbes] = useState<
    Record<number, { text: string; hostkey?: boolean }>
  >({});
  // 操作目标实例
  const [opInstanceId, setOpInstanceId] = useState<number | null>(null);
  // 模型路径
  const [modelPath, setModelPath] = useState('');
  // 服务端口
  const [opPort, setOpPort] = useState(8080);
  // 后台操作状态
  const [ops, setOps] = useState<RemoteOpState | null>(null);
  // 隧道列表
  const [tunnels, setTunnels] = useState<RemoteTunnelInfo[]>([]);
  // 隧道打开中
  const [tunnelBusy, setTunnelBusy] = useState(false);
  // 模型仓库 id
  const [repo, setRepo] = useState('');
  // 本地文件路径（上传用）
  const [localPath, setLocalPath] = useState('');
  // 实例上的模型文件
  const [modelFiles, setModelFiles] = useState<{ path: string; size: number; name: string }[]>([]);
  // 读取文件中
  const [filesBusy, setFilesBusy] = useState(false);

  // 列出实例上的模型文件
  const loadModelFiles = useCallback(async () => {
    if (opInstanceId === null || filesBusy) return;
    setFilesBusy(true);
    try {
      const result = await localLlmApi.remoteModelFiles(opInstanceId);
      if ('files' in result) setModelFiles(result.files);
      else setMessage(result.error);
    } catch {
      setMessage('读取模型文件失败');
    } finally {
      setFilesBusy(false);
    }
  }, [filesBusy, opInstanceId]);

  // 在实例上下载模型仓库
  const downloadModel = useCallback(async () => {
    if (opInstanceId === null || ops?.running || !repo.trim()) return;
    try {
      setOps(
        await localLlmApi.remoteOpsStart({
          kind: 'download',
          instanceId: opInstanceId,
          repo: repo.trim(),
        }),
      );
    } catch {
      setMessage('下载任务未能启动');
    }
  }, [opInstanceId, ops, repo]);

  // 读取隧道列表
  const loadTunnels = useCallback(async () => {
    try {
      setTunnels(await localLlmApi.remoteTunnelList());
    } catch {
      // 忽略
    }
  }, []);

  // 打开一条隧道（暴露到本地端口）
  const openTunnel = useCallback(async () => {
    if (opInstanceId === null || tunnelBusy) return;
    setTunnelBusy(true);
    try {
      const tunnel = await localLlmApi.remoteTunnelOpen(opInstanceId, opPort);
      setTunnels((previous) => [...previous.filter((item) => item.key !== tunnel.key), tunnel]);
      if (tunnel.status !== 'ready') setMessage('隧道未能探活，可稍后重试');
    } catch {
      setMessage('隧道打开失败（检查 ssh 可用性与实例状态）');
    } finally {
      setTunnelBusy(false);
    }
  }, [opInstanceId, opPort, tunnelBusy]);

  // 关闭隧道
  const closeTunnel = useCallback(async (key: string) => {
    if (tunnelBusy) return;
    setTunnelBusy(true);
    try {
      await localLlmApi.remoteTunnelClose(key);
      setTunnels((previous) => previous.filter((item) => item.key !== key));
    } catch {
      setMessage('关闭隧道失败');
    } finally {
      setTunnelBusy(false);
    }
  }, [tunnelBusy]);

  // 启动一个后台操作
  const runOp = useCallback(
    async (kind: 'install' | 'start' | 'status' | 'stop' | 'download') => {
      if (opInstanceId === null || ops?.running) return;
      try {
        setOps(
          await localLlmApi.remoteOpsStart({
            kind,
            instanceId: opInstanceId,
            modelPath,
            port: opPort,
          }),
        );
      } catch {
        setMessage('操作未能启动（检查密钥与实例状态）');
      }
    },
    [modelPath, opInstanceId, opPort, ops],
  );

  // 操作运行中轮询状态
  useEffect(() => {
    if (!ops?.running) return undefined;
    const timer = setInterval(() => {
      void localLlmApi
        .remoteOpsStatus()
        .then(setOps)
        .catch(() => undefined);
    }, 2000);
    return () => clearInterval(timer);
  }, [ops]);

  // 探测一台实例（ssh）
  const probeInstance = useCallback(async (instanceId: number) => {
    if (probing !== null) return;
    setProbing(instanceId);
    try {
      const result = await localLlmApi.remoteProbe(instanceId);
      if (result.ok) {
        const { gpus, diskFreeGb, os, hasLlama } = result.probe;
        setProbes((previous) => ({
          ...previous,
          [instanceId]: {
            text: `GPU ${gpus.length} × ${gpus[0]?.name ?? '?'} · 剩余 ${diskFreeGb}GB · ${os} · llama.cpp ${
              hasLlama ? '已装' : '未装'
            }${result.note ? ` · ${result.note}` : ''}`,
          },
        }));
      } else {
        setProbes((previous) => ({
          ...previous,
          [instanceId]: { text: `${result.error}`, hostkey: result.kind === 'hostkey' },
        }));
      }
    } catch {
      setProbes((previous) => ({ ...previous, [instanceId]: { text: '探测失败' } }));
    } finally {
      setProbing(null);
    }
  }, [probing]);

  // 遗忘主机密钥后重试由用户再次点探测
  const forgetHostkey = useCallback(async (instanceId: number) => {
    try {
      await localLlmApi.remoteForgetHostkey(instanceId);
      setProbes((previous) => ({ ...previous, [instanceId]: { text: '已遗忘主机密钥，可重新探测' } }));
    } catch {
      setMessage('清除主机密钥失败');
    }
  }, []);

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
        <Card>
          <Row>
            <strong>实例（{instances.length}）</strong>
            <Button size="small" loading={busy} disabled={busy} onClick={() => void loadInstances()}>
              读取实例
            </Button>
          </Row>
          <Row>
            <SelectWidth>
              <Select
                placeholder="操作实例"
                value={opInstanceId ?? undefined}
                options={instances.map((instance) => ({
                  value: instance.id,
                  label: `#${instance.id} ${instance.label || instance.gpuName}`,
                }))}
                onChange={(value: number) => setOpInstanceId(value)}
              />
            </SelectWidth>
            <Input
              placeholder="实例上的模型文件绝对路径"
              value={modelPath}
              onChange={(event) => setModelPath(event.target.value)}
            />
            <InputNumber
              size="small"
              min={1024}
              max={65535}
              value={opPort}
              onChange={(value) => setOpPort(typeof value === 'number' ? value : 8080)}
            />
            <Button size="small" disabled={opInstanceId === null || !!ops?.running} onClick={() => void runOp('install')}>
              安装环境
            </Button>
            <Button
              size="small"
              type="primary"
              disabled={opInstanceId === null || !!ops?.running || !modelPath.trim()}
              onClick={() => void runOp('start')}
            >
              启动服务
            </Button>
            <Button size="small" disabled={opInstanceId === null || !!ops?.running} onClick={() => void runOp('status')}>
              查询状态
            </Button>
            <Button size="small" danger disabled={opInstanceId === null || !!ops?.running} onClick={() => void runOp('stop')}>
              停止服务
            </Button>
            <Button
              size="small"
              loading={tunnelBusy}
              disabled={opInstanceId === null || tunnelBusy}
              onClick={() => void openTunnel()}
            >
              暴露到本地
            </Button>
          </Row>
          <Row>
            <Input
              placeholder="模型仓库 org/name（下载 GGUF 到实例）"
              value={repo}
              onChange={(event) => setRepo(event.target.value)}
            />
            <Button size="small" disabled={opInstanceId === null || !!ops?.running || !repo.trim()} onClick={() => void downloadModel()}>
              下载模型
            </Button>
            <Button size="small" loading={filesBusy} disabled={opInstanceId === null || filesBusy} onClick={() => void loadModelFiles()}>
              列出模型文件
            </Button>
          </Row>
          <Row>
            <Input
              placeholder="本机模型文件绝对路径（上传，≤32GB）"
              value={localPath}
              onChange={(event) => setLocalPath(event.target.value)}
            />
            <Button
              size="small"
              disabled={opInstanceId === null || !!ops?.running || !localPath.trim()}
              onClick={() =>
                void (async () => {
                  if (opInstanceId === null) return;
                  try {
                    setOps(
                      await localLlmApi.remoteOpsStart({
                        kind: 'upload',
                        instanceId: opInstanceId,
                        localPath: localPath.trim(),
                      }),
                    );
                  } catch {
                    setMessage('上传任务未能启动');
                  }
                })()
              }
            >
              上传到实例
            </Button>
          </Row>
          {modelFiles.map((file) => (
            <Row key={file.path}>
              <Hint>{`${file.name} · ${Math.round(file.size / 1024 / 1024)}MB · ${file.path}`}</Hint>
              <Button size="small" onClick={() => setModelPath(file.path)}>
                用作启动路径
              </Button>
            </Row>
          ))}
          {ops ? (
            <OpsOutput aria-label="远程操作输出">
              {ops.running ? `执行中（${ops.kind} · 实例 ${ops.instanceId}）\n` : ''}
              {ops.error ? `错误：${ops.error}\n` : ''}
              {ops.lines.slice(-12).join('\n')}
            </OpsOutput>
          ) : null}
          {tunnels.length > 0 ? (
            <Row>
              {tunnels.map((tunnel) => (
                <Hint key={tunnel.key}>
                  {`vast/${tunnel.name} → 127.0.0.1:${tunnel.localPort}（${
                    tunnel.status === 'ready' ? '就绪' : tunnel.status === 'opening' ? '连接中' : '已断开'
                  }）`}
                  <Button size="small" loading={tunnelBusy} disabled={tunnelBusy} onClick={() => void closeTunnel(tunnel.key)}>
                    关闭
                  </Button>
                </Hint>
              ))}
            </Row>
          ) : null}
          {instances.map((instance) => (
            <ItemRow key={instance.id}>
              <Name>
                #{instance.id} {instance.label || instance.gpuName} · {instance.numGpus}×{instance.gpuRamMiB}MiB
              </Name>
              <Hint>{`${instance.status} · $${instance.dollarsPerHour.toFixed(3)}/h`}</Hint>
              {rentals.app.includes(instance.id) ? <Hint>本应用租的</Hint> : null}
              {rentals.attached.includes(instance.id) ? <Hint>已附着</Hint> : null}
              <Button
                size="small"
                loading={probing === instance.id}
                disabled={probing !== null}
                onClick={() => void probeInstance(instance.id)}
              >
                探测
              </Button>
              <Button
                size="small"
                loading={attaching}
                disabled={attaching}
                onClick={() => void toggleAttach(instance.id, !rentals.attached.includes(instance.id))}
              >
                {rentals.attached.includes(instance.id) ? '停止使用' : '附着使用'}
              </Button>
              {probes[instance.id] ? (
                <Hint>
                  {probes[instance.id].text}
                  {probes[instance.id].hostkey ? (
                    <Button size="small" onClick={() => void forgetHostkey(instance.id)}>
                      遗忘主机密钥
                    </Button>
                  ) : null}
                </Hint>
              ) : null}
              <Button size="small" disabled={busy} onClick={() => void act(instance.id, 'start')}>
                启动
              </Button>
              <Button size="small" disabled={busy} onClick={() => void act(instance.id, 'stop')}>
                停止
              </Button>
              <Button size="small" danger disabled={busy} onClick={() => void act(instance.id, 'destroy')}>
                销毁
              </Button>
            </ItemRow>
          ))}
        </Card>
        <Card>
          <strong>优惠搜索</strong>
          <Row>
            <Hint>显存 ≥ GB</Hint>
            <InputNumber
              size="small"
              min={1}
              max={2000}
              value={filter.minVramGb}
              onChange={(value) =>
                setFilter((p) => ({ ...p, minVramGb: typeof value === 'number' ? value : p.minVramGb }))
              }
            />
            <Hint>$/时 ≤</Hint>
            <InputNumber
              size="small"
              min={0.01}
              step={0.1}
              value={filter.maxDollarsPerHour ?? undefined}
              onChange={(value) =>
                setFilter((p) => ({ ...p, maxDollarsPerHour: typeof value === 'number' ? value : null }))
              }
            />
            <Input
              size="small"
              value={filter.gpuName}
              placeholder="显卡型号（可空）"
              onChange={(event) => setFilter((p) => ({ ...p, gpuName: event.target.value }))}
            />
            <Select
              size="small"
              value={filter.sort}
              options={OFFER_SORTS.map((s) => ({ value: s, label: SORT_LABELS[s] }))}
              onChange={(value: OfferSort) => setFilter((p) => ({ ...p, sort: value }))}
            />
            <Button size="small" type="primary" loading={busy} disabled={busy} onClick={() => void search()}>
              搜索
            </Button>
          </Row>
          {offers ? <Hint>返回 {offers.length} 条（忽略名单隐藏 {hiddenCount} 条）</Hint> : null}
          {(offers ?? []).slice(0, 20).map((offer) => (
            <ItemRow key={offer.id}>
              <Name>
                {offer.gpuName} ×{offer.numGpus} · {offer.geolocation} · 机器 {offer.machineId}
              </Name>
              <Hint>
                ${offer.dollarsPerHour.toFixed(3)}/h · 可靠性 {Math.round(offer.reliability * 100)}%
              </Hint>
              <Button
                size="small"
                type="primary"
                loading={renting === offer.id}
                disabled={renting !== null}
                onClick={() => void rentOffer(offer.id)}
              >
                租用
              </Button>
              <Button
                size="small"
                loading={marking === `favorite:${offer.machineId}`}
                disabled={marking !== null}
                onClick={() => void mark('favorite', offer.machineId, favorites.has(offer.machineId))}
              >
                {favorites.has(offer.machineId) ? '取消收藏' : '收藏'}
              </Button>
              <Button
                size="small"
                loading={marking === `ignore:${offer.machineId}`}
                disabled={marking !== null}
                onClick={() => void mark('ignore', offer.machineId, ignored.has(offer.machineId))}
              >
                {ignored.has(offer.machineId) ? '取消忽略' : '忽略'}
              </Button>
            </ItemRow>
          ))}
        </Card>
        <Card>
          <strong>忽略 {machines?.ignored.length ?? 0} · 收藏 {machines?.favorites.length ?? 0}</strong>
          {(machines?.favorites ?? []).map((favorite) => (
            <ItemRow key={`f-${favorite.machineId}`}>
              <Name>机器 {favorite.machineId} · {favorite.gpu}</Name>
              <Hint>{favorite.note}</Hint>
              <Button
                size="small"
                loading={marking === `favorite:${favorite.machineId}`}
                disabled={marking !== null}
                onClick={() => void mark('favorite', favorite.machineId, true)}
              >
                取消收藏
              </Button>
            </ItemRow>
          ))}
          {(machines?.ignored ?? []).map((ignoredMachine) => (
            <ItemRow key={`i-${ignoredMachine.machineId}`}>
              <Name>机器 {ignoredMachine.machineId} · {ignoredMachine.gpu}</Name>
              <Hint>{ignoredMachine.note}</Hint>
              <Button
                size="small"
                loading={marking === `ignore:${ignoredMachine.machineId}`}
                disabled={marking !== null}
                onClick={() => void mark('ignore', ignoredMachine.machineId, true)}
              >
                取消忽略
              </Button>
            </ItemRow>
          ))}
        </Card>
      </Column>
    </Wrap>
  );
}
