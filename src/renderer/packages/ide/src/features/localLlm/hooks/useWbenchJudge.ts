/**
 * 写作基准的评审任务 hook：发起 / 停止与进度轮询回写（含在途防重与孤儿任务重连）。
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import type { Dispatch, SetStateAction } from 'react';
import type { WritingBenchRun } from '../../../../../../../shared/localLlm/writingBench';
import type { JudgeVerdict } from '../../../../../../../shared/localLlm/judge';
import { localLlmApi } from '../apis/localLlmApi';
import { useLocalLlmT } from '../i18n/useLocalLlmT';

// 评审任务状态
export interface JudgeJob {
  jobId: string;
  runId: string;
  done: number;
  total: number;
  note: string | null;
}

// hook 依赖
interface WbenchJudgeDeps {
  run: WritingBenchRun | null;
  setError: (message: string | null) => void;
  setRun: Dispatch<SetStateAction<WritingBenchRun | null>>;
}

// 评审任务状态与轮询
export function useWbenchJudge(deps: WbenchJudgeDeps) {
  const { run, setError, setRun } = deps;
  // 翻译函数
  const t = useLocalLlmT();
  // 当前评审任务
  const [judgeJob, setJudgeJob] = useState<JudgeJob | null>(null);
  // 启动请求在途状态与同步锁
  const [starting, setStarting] = useState(false);
  const startingRef = useRef(false);

  // 开始评审
  const startJudge = useCallback(
    async (modelId: string, criteria: string, bothOrders: boolean) => {
      if (!run || judgeJob || startingRef.current) return;
      const byKey = new Map(run.outputs.map((output) => [output.key, output]));
      const items = run.pairs.flatMap((pair) => {
        const a = byKey.get(pair.a);
        const b = byKey.get(pair.b);
        if (!a || !b || !a.text.trim() || !b.text.trim()) return [];
        return [
          {
            key: pair.id,
            task: run.prompts.find((prompt) => prompt.id === pair.promptId)?.text ?? '',
            a: a.text,
            b: b.text,
          },
        ];
      });
      if (items.length === 0) {
        setError(t('llm.没有可评审的配对（需要两个候选的输出都已完成）。'));
        return;
      }
      startingRef.current = true;
      setStarting(true);
      try {
        const { jobId } = await localLlmApi.judgeStart({
          source: 'wbench',
          sourceId: run.id,
          modelId,
          criteria,
          bothOrders,
          items,
        });
        setJudgeJob({ jobId, runId: run.id, done: 0, total: items.length, note: null });
        setError(null);
      } catch {
        // 若后端其实已有本运行的评审在跑，恢复对其跟踪而不是陷入无法停止状态
        const active = await localLlmApi.judgeActive().catch(() => []);
        const runningJob = active.find((item) => item.source === 'wbench' && item.sourceId === run.id);
        if (runningJob) {
          setJudgeJob({
            jobId: runningJob.jobId,
            runId: run.id,
            done: runningJob.done,
            total: runningJob.total,
            note: runningJob.note,
          });
          setError(null);
        } else {
          setError(t('llm.无法开始评审'));
        }
      } finally {
        startingRef.current = false;
        setStarting(false);
      }
    },
    [judgeJob, run, setError, t],
  );

  // 停止评审（停止请求失败时保持跟踪与停止入口）
  const stopJudge = useCallback(async () => {
    if (!judgeJob) return;
    try {
      await localLlmApi.judgeStop(judgeJob.jobId);
      setJudgeJob(null);
    } catch {
      setError(t('llm.无法停止评审，请稍后重试'));
    }
  }, [judgeJob, setError, t]);

  // 挂载或切回当前运行页时，若后端仍有本运行的评审在跑则自动恢复跟踪
  useEffect(() => {
    if (!run || judgeJob) return;
    let active = true;
    void localLlmApi.judgeActive()
      .then((list) => {
        const found = list.find((item) => item.source === 'wbench' && item.sourceId === run.id);
        if (active && found) {
          setJudgeJob({
            jobId: found.jobId,
            runId: run.id,
            done: found.done,
            total: found.total,
            note: found.note,
          });
        }
      })
      .catch(() => undefined);
    return () => { active = false; };
  }, [run, judgeJob]);

  const activeJobId = judgeJob?.jobId ?? null;
  const activeRunId = judgeJob?.runId ?? null;
  // 连续轮询失败计数（容忍瞬时网络抖动，不一次失败就丢任务跟踪）
  const failCountRef = useRef(0);

  // 轮询评审进度，结束后写回裁决
  useEffect(() => {
    if (!activeJobId) return;
    let cancelled = false;
    const timer = setInterval(() => {
      void (async () => {
        try {
          const active = await localLlmApi.judgeActive();
          if (cancelled) return;
          const progress = active.find((item) => item.jobId === activeJobId);
          failCountRef.current = 0;
          if (progress) {
            setJudgeJob((previous) => {
              if (!previous) return previous;
              // 进度数值未变化时不产生新对象引用，避免无意义重渲染
              if (
                previous.done === progress.done &&
                previous.total === progress.total &&
                previous.note === progress.note
              ) {
                return previous;
              }
              return { ...previous, done: progress.done, total: progress.total, note: progress.note };
            });
            return;
          }
          const verdicts = await localLlmApi.judgeVerdicts(activeJobId);
          if (cancelled) return;
          const byVerdictMap = new Map(verdicts.map((event) => [event.key, event.verdict as JudgeVerdict]));
          setRun((previous) => {
            if (!previous || previous.id !== activeRunId) return previous;
            const updated: WritingBenchRun = {
              ...previous,
              pairs: previous.pairs.map((pair) =>
                byVerdictMap.has(pair.id) ? { ...pair, judge: byVerdictMap.get(pair.id) ?? null } : pair,
              ),
            };
            void localLlmApi.wbenchSave(updated).catch(() => undefined);
            return updated;
          });
          setJudgeJob(null);
        } catch {
          // 网络瞬时异常累计 3 次再放弃跟踪，避免单次抖动丢弃任务
          failCountRef.current += 1;
          if (failCountRef.current >= 3) {
            setJudgeJob(null);
            setError(t('llm.连续多次读取评审进度失败，已停止界面跟踪；可重新打开运行页重连'));
          }
        }
      })();
    }, 1500);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [activeJobId, activeRunId, setError, setRun, t]);

  return { judgeJob, starting, startJudge, stopJudge };
}
