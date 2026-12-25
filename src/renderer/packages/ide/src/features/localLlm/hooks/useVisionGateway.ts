/**
 * 对外视觉 MCP / Skill 网关控制 hook。
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import type { VisionGatewayStatus } from '../../../../../../../shared/localLlm/vision';
import { localLlmApi } from '../apis/localLlmApi';
import { useLocalLlmT } from '../i18n/useLocalLlmT';

// 忙状态种类
type GatewayBusy = 'start' | 'stop' | 'export' | 'install' | 'uninstall' | 'copy' | null;

// 对外网关 hook
export function useVisionGateway() {
  // 读取界面翻译函数
  const t = useLocalLlmT();
  const [status, setStatus] = useState<VisionGatewayStatus | null>(null);
  const [portInput, setPortInput] = useState<number>(19321);
  const [busy, setBusy] = useState<GatewayBusy>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const lockRef = useRef(false);

  useEffect(() => {
    let alive = true;
    localLlmApi.visionGatewayStatus()
      .then((s) => { if (alive) setStatus(s); })
      .catch(() => { if (alive) setError(t('llm.读取对外 MCP 服务状态失败')); });
    return () => { alive = false; };
  }, [t]);

  // 带互斥锁执行动作
  const run = useCallback(async (kind: GatewayBusy, fn: () => Promise<void>) => {
    if (lockRef.current) return;
    lockRef.current = true;
    setBusy(kind);
    setError(null);
    setNotice(null);
    try {
      await fn();
    } catch (e) {
      setError(e instanceof Error ? e.message : t('llm.操作失败'));
    } finally {
      lockRef.current = false;
      setBusy(null);
    }
  }, [t]);

  // 启动本地 MCP 服务
  const start = useCallback(() => run('start', async () => {
    const next = await localLlmApi.visionGatewayStart({ port: portInput > 0 ? portInput : 0 });
    setStatus(next);
    setNotice(t('llm.MCP 服务已启动：{{p0}}', { p0: next.url ?? '' }));
  }), [portInput, run, t]);

  // 停止服务
  const stop = useCallback(() => run('stop', async () => {
    const next = await localLlmApi.visionGatewayStop();
    setStatus(next);
    setNotice(t('llm.MCP 服务已停止'));
  }), [run, t]);

  // 复制文本到剪贴板
  const copyText = useCallback((text: string, label: string) => run('copy', async () => {
    await navigator.clipboard.writeText(text);
    setNotice(t('llm.{{p0}} 已复制到剪贴板，可直接粘贴到外部工具配置中。', { p0: label }));
  }), [run, t]);

  // Skill 包动作
  const skillAction = useCallback((action: 'export' | 'install' | 'uninstall') => run(action, async () => {
    const res = await localLlmApi.visionSkillInstall({ action });
    if (!res.ok) {
      setError(res.error || t('llm.Skill 操作失败'));
      return;
    }
    const latest = await localLlmApi.visionGatewayStatus();
    setStatus(latest);
    if (!res.canceled) {
      const doneText = res.message ?? t('llm.操作完成');
      setNotice(res.path ? t('llm.{{p0}}：{{p1}}', { p0: doneText, p1: res.path }) : doneText);
    }
  }), [run, t]);

  return { status, portInput, setPortInput, busy, notice, error, setError, start, stop, copyText, skillAction };
}
