/**
 * vast.ai 实例远程操作 hook：探测 / 后台任务 / 隧道 / 模型文件。
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { localLlmApi } from '../apis/localLlmApi';
import type { RemoteOpState } from '../../../../../../../shared/localLlm/remoteOps';
import type { RemoteTunnelInfo } from '../../../../../../../shared/localLlm/remoteTunnels';
import { useLocalLlmT } from '../i18n/useLocalLlmT';

// hook 依赖
interface VastRemoteOpsDeps {
  setMessage: (message: string | null) => void;
}

// 实例远程操作状态与动作
export function useVastRemoteOps(deps: VastRemoteOpsDeps) {
  const { setMessage } = deps;
  // 翻译函数
  const t = useLocalLlmT();
  // 操作目标实例
  const [opInstanceId, setOpInstanceId] = useState<number | null>(null);
  // 模型路径
  const [modelPath, setModelPath] = useState('');
  // 视觉投影 mmproj 远端路径（可选）
  const [mmprojPath, setMmprojPath] = useState('');
  // 服务端口
  const [opPort, setOpPort] = useState(8080);
  // 后台操作状态
  const [ops, setOps] = useState<RemoteOpState | null>(null);
  // 启动请求在途状态与同步锁
  const [starting, setStarting] = useState(false);
  const startingRef = useRef(false);

  // 启动后台操作的统一包装（在途期间锁定防重复提交）
  const beginOp = useCallback(async (body: Parameters<typeof localLlmApi.remoteOpsStart>[0]) => {
    if (startingRef.current || ops?.running) return;
    startingRef.current = true;
    setStarting(true);
    try {
      setOps(await localLlmApi.remoteOpsStart(body));
    } catch {
      setMessage(t('llm.操作未能启动（检查密钥与实例状态）'));
    } finally {
      startingRef.current = false;
      setStarting(false);
    }
  }, [ops?.running, setMessage, t]);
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
      setMessage(t('llm.读取模型文件失败'));
    } finally {
      setFilesBusy(false);
    }
  }, [filesBusy, opInstanceId, setMessage, t]);

  // 在实例上下载模型仓库
  const downloadModel = useCallback(async () => {
    if (opInstanceId === null || ops?.running || !repo.trim()) return;
    await beginOp({ kind: 'download', instanceId: opInstanceId, repo: repo.trim() });
  }, [beginOp, opInstanceId, ops?.running, repo]);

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
      if (tunnel.status !== 'ready') setMessage(t('llm.隧道未能探活，可稍后重试'));
    } catch {
      setMessage(t('llm.隧道打开失败（检查 ssh 可用性与实例状态）'));
    } finally {
      setTunnelBusy(false);
    }
  }, [opInstanceId, opPort, setMessage, t, tunnelBusy]);

  // 关闭隧道
  const closeTunnel = useCallback(
    async (key: string) => {
      if (tunnelBusy) return;
      setTunnelBusy(true);
      try {
        await localLlmApi.remoteTunnelClose(key);
        setTunnels((previous) => previous.filter((item) => item.key !== key));
      } catch {
        setMessage(t('llm.关闭隧道失败'));
      } finally {
        setTunnelBusy(false);
      }
    },
    [setMessage, t, tunnelBusy],
  );

  // 启动一个后台操作
  const runOp = useCallback(
    async (kind: 'install' | 'start' | 'status' | 'stop') => {
      if (opInstanceId === null || ops?.running) return;
      await beginOp({
        kind,
        instanceId: opInstanceId,
        modelPath,
        port: opPort,
        ...(kind === 'start' && mmprojPath.trim() ? { mmprojPath: mmprojPath.trim() } : {}),
      });
    },
    [beginOp, mmprojPath, modelPath, opInstanceId, opPort, ops?.running],
  );

  // 启动本机文件上传任务
  const uploadLocal = useCallback(async () => {
    if (opInstanceId === null || ops?.running || !localPath.trim()) return;
    await beginOp({ kind: 'upload', instanceId: opInstanceId, localPath: localPath.trim() });
  }, [beginOp, localPath, opInstanceId, ops?.running]);

  // 操作运行中轮询状态
  const opsRunning = Boolean(ops?.running);
  useEffect(() => {
    if (!opsRunning) return undefined;
    const timer = setInterval(() => {
      void localLlmApi
        .remoteOpsStatus()
        .then(setOps)
        .catch(() => undefined);
    }, 2000);
    return () => clearInterval(timer);
  }, [opsRunning]);

  // 探测一台实例（ssh）
  const probeInstance = useCallback(
    async (instanceId: number) => {
      if (probing !== null) return;
      setProbing(instanceId);
      try {
        const result = await localLlmApi.remoteProbe(instanceId);
        if (result.ok) {
          const { gpus, diskFreeGb, os, hasLlama } = result.probe;
          // 探测结果文本
          const probeText = t('llm.GPU {{p0}} × {{p1}} · 剩余 {{p2}}GB · {{p3}} · llama.cpp {{p4}}', {
            p0: gpus.length,
            p1: gpus[0]?.name ?? '?',
            p2: diskFreeGb,
            p3: os,
            p4: hasLlama ? t('llm.已装') : t('llm.未装'),
          });
          setProbes((previous) => ({
            ...previous,
            [instanceId]: {
              text: result.note ? `${probeText} · ${result.note}` : probeText,
            },
          }));
        } else {
          setProbes((previous) => ({
            ...previous,
            [instanceId]: { text: `${result.error}`, hostkey: result.kind === 'hostkey' },
          }));
        }
      } catch {
        setProbes((previous) => ({ ...previous, [instanceId]: { text: t('llm.探测失败') } }));
      } finally {
        setProbing(null);
      }
    },
    [probing, t],
  );

  // 遗忘主机密钥，之后可重新探测
  const forgetHostkey = useCallback(
    async (instanceId: number) => {
      try {
        await localLlmApi.remoteForgetHostkey(instanceId);
        setProbes((previous) => ({
          ...previous,
          [instanceId]: { text: t('llm.已遗忘主机密钥，可重新探测') },
        }));
      } catch {
        setMessage(t('llm.清除主机密钥失败'));
      }
    },
    [setMessage, t],
  );

  return {
    starting,
    opInstanceId,
    setOpInstanceId,
    modelPath,
    setModelPath,
    mmprojPath,
    setMmprojPath,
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
