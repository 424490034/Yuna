/**
 * vast.ai 实例远程操作 hook：探测 / 后台任务 / 隧道 / 模型文件。
 */
import { useCallback, useEffect, useState } from 'react';
import { localLlmApi } from '../apis/localLlmApi';
import type { RemoteOpState } from '../../../../../../../shared/localLlm/remoteOps';
import type { RemoteTunnelInfo } from '../../../../../../../shared/localLlm/remoteTunnels';

// hook 依赖
interface VastRemoteOpsDeps {
  setMessage: (message: string | null) => void;
}

// 实例远程操作状态与动作
export function useVastRemoteOps(deps: VastRemoteOpsDeps) {
  const { setMessage } = deps;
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
  // 隧道操作中
  const [tunnelBusy, setTunnelBusy] = useState(false);
  // 模型仓库 id
  const [repo, setRepo] = useState('');
  // 本地文件路径（上传用）
  const [localPath, setLocalPath] = useState('');
  // 实例上的模型文件
  const [modelFiles, setModelFiles] = useState<{ path: string; size: number; name: string }[]>([]);
  // 读取文件中
  const [filesBusy, setFilesBusy] = useState(false);
  // 探测中的实例
  const [probing, setProbing] = useState<number | null>(null);
  // 探测结果（含失败信息）
  const [probes, setProbes] = useState<Record<number, { text: string; hostkey?: boolean }>>({});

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
  }, [filesBusy, opInstanceId, setMessage]);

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
  }, [opInstanceId, ops, repo, setMessage]);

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
  }, [opInstanceId, opPort, setMessage, tunnelBusy]);

  // 关闭隧道
  const closeTunnel = useCallback(
    async (key: string) => {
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
    },
    [setMessage, tunnelBusy],
  );

  // 启动一个后台操作
  const runOp = useCallback(
    async (kind: 'install' | 'start' | 'status' | 'stop') => {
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
    [modelPath, opInstanceId, opPort, ops, setMessage],
  );

  // 启动本机文件上传任务
  const uploadLocal = useCallback(async () => {
    if (opInstanceId === null || ops?.running || !localPath.trim()) return;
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
  }, [localPath, opInstanceId, ops, setMessage]);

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
  const probeInstance = useCallback(
    async (instanceId: number) => {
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
    },
    [probing],
  );

  // 遗忘主机密钥，之后可重新探测
  const forgetHostkey = useCallback(
    async (instanceId: number) => {
      try {
        await localLlmApi.remoteForgetHostkey(instanceId);
        setProbes((previous) => ({ ...previous, [instanceId]: { text: '已遗忘主机密钥，可重新探测' } }));
      } catch {
        setMessage('清除主机密钥失败');
      }
    },
    [setMessage],
  );

  return {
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
  };
}
