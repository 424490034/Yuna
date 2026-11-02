// info 诊断对话框控制器：引擎运行 + 状态轮询 + 一键修复动作
// info 状态机形状与服务端 DoctorState 一致；running 态由 effect 定时续约轮询，终态自动停止

import { useCallback, useEffect, useRef, useState } from 'react';

import { useDoctorCancel, useDoctorFix, useDoctorRun, useDoctorState } from '../../apis/codeCli';
import type { DoctorCheckId, DoctorCheckResult, DoctorState } from '../../../../../../../../shared/types/doctor';

// info 运行期轮询间隔
const POLL_INTERVAL_MS = 800;

// info 修复动作的界面反馈
export interface DiagnoseFixNotice {
  // info done 清理成功 / relaunch 需重启生效 / failed 失败 / stale 结论过期
  kind: 'done' | 'relaunch' | 'failed' | 'stale';
  // info failed 时的失败原因
  message?: string;
}

/** 诊断对话框控制器（open 控制启停：打开自动运行一轮，关闭复位） */
export function useDiagnoseController(open: boolean) {
  // info 引擎通道句柄
  const [, runDoctor] = useDoctorRun();
  const [, fetchState] = useDoctorState();
  const [, fixDoctor] = useDoctorFix();
  const [, cancelDoctor] = useDoctorCancel();
  // info 诊断状态机（渲染层数据源）
  const [state, setState] = useState<DoctorState>({ status: 'idle' });
  // info 正在执行修复的检查（按钮 loading）
  const [fixingId, setFixingId] = useState<DoctorCheckId | null>(null);
  // info 最近一次修复的界面反馈
  const [fixNotice, setFixNotice] = useState<DiagnoseFixNotice | null>(null);
  // info 运行失败信息
  const [error, setError] = useState<string | null>(null);
  // info 最近一次完成的 runId（修复请求凭它绑定结论）
  const runIdRef = useRef<string | null>(null);

  // info 单次轮询：读取服务端状态机并落地（续约由下方 effect 状态驱动）
  const poll = useCallback(async () => {
    const res = await fetchState().catch(() => undefined);
    const next = res?.data?.data;
    if (!next) return;
    setState(next);
    if (next.status === 'completed') runIdRef.current = next.report.runId;
  }, [fetchState]);

  // info 执行诊断：同步完成直接落状态；busy/canceled 交给轮询接管
  const run = useCallback(async () => {
    setFixNotice(null);
    setError(null);
    try {
      const res = await runDoctor({ data: { tier: 'quick' } });
      const result = res?.data?.data;
      if (result?.status === 'completed') {
        runIdRef.current = result.report.runId;
        setState({ status: 'completed', report: result.report });
        return;
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      return;
    }
    await poll();
  }, [poll, runDoctor]);

  // info 轮询续约：running 态定时重入（对话框关闭或终态即停）
  useEffect(() => {
    if (!open || state.status !== 'running') return undefined;
    const timer = setTimeout(() => {
      void poll();
    }, POLL_INTERVAL_MS);
    return () => clearTimeout(timer);
  }, [open, state, poll]);

  // info 单条结论回写（修复后复探结果合并进报告）
  const patchCheck = useCallback((result: DoctorCheckResult) => {
    setState((prev) => {
      if (prev.status !== 'completed') return prev;
      const results = [...new Map([...prev.report.results, result].map((item) => [item.id, item])).values()];
      return { status: 'completed', report: { ...prev.report, results } };
    });
  }, []);

  // info 执行一键修复（targeted 修复透传 target；结论按结果分类落反馈）
  const fix = useCallback(
    async (checkId: DoctorCheckId, fixId: string, target?: string) => {
      if (!runIdRef.current) {
        setFixNotice({ kind: 'stale' });
        return;
      }
      setFixingId(checkId);
      setFixNotice(null);
      try {
        const res = await fixDoctor({
          data: { runId: runIdRef.current, checkId, fixId, ...(target !== undefined ? { target } : {}) },
        });
        const result = res?.data?.data;
        if (!result) {
          setFixNotice({ kind: 'stale' });
          return;
        }
        if (result.status === 'fixed') {
          setFixNotice({ kind: 'done' });
          patchCheck(result.result);
          return;
        }
        if (result.status === 'requires_relaunch') {
          setFixNotice({ kind: 'relaunch' });
          patchCheck(result.result);
          return;
        }
        if (result.status === 'failed') {
          setFixNotice({ kind: 'failed', message: result.message });
          return;
        }
        setFixNotice({ kind: 'stale' });
      } catch (err) {
        setFixNotice({ kind: 'failed', message: err instanceof Error ? err.message : String(err) });
      } finally {
        setFixingId(null);
      }
    },
    [fixDoctor, patchCheck],
  );

  // info 取消进行中的诊断（取消后拉一次终态）
  const cancel = useCallback(async () => {
    if (state.status !== 'running') return;
    await cancelDoctor({ data: { runId: state.runId } }).catch(() => undefined);
    await poll();
  }, [cancelDoctor, poll, state]);

  // info 对话框开合：打开自动运行，关闭复位
  useEffect(() => {
    if (open) {
      void run();
      return;
    }
    setState({ status: 'idle' });
    runIdRef.current = null;
    setFixingId(null);
    setFixNotice(null);
    setError(null);
  }, [open, run]);

  return { state, fixingId, fixNotice, error, run, fix, cancel };
}
