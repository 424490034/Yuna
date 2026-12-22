/**
 * 写作基准的评审任务 hook：发起 / 停止与进度轮询回写。
 */
import { useCallback, useEffect, useState } from 'react';
import type { Dispatch, SetStateAction } from 'react';
import type { WritingBenchRun } from '../../../../../../../../shared/localLlm/writingBench';
import type { JudgeVerdict } from '../../../../../../../../shared/localLlm/judge';
import { localLlmApi } from '../apis/localLlmApi';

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
  // 当前评审任务
  const [judgeJob, setJudgeJob] = useState<JudgeJob | null>(null);

  // 开始评审
  const startJudge = useCallback(
    async (modelId: string, criteria: string, bothOrders: boolean) => {
      if (!run || judgeJob) return;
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
        setError('没有可评审的配对（需要两个候选的输出都已完成）。');
        return;
      }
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
        setError('无法开始评审');
      }
    },
    [judgeJob, run, setError],
  );

  // 停止评审
  const stopJudge = useCallback(async () => {
    if (!judgeJob) return;
    try {
      await localLlmApi.judgeStop(judgeJob.jobId);
    } catch {
      setError('无法停止评审');
    }
    setJudgeJob(null);
  }, [judgeJob, setError]);

  // 轮询评审进度，结束后写回裁决
  useEffect(() => {
    if (!judgeJob) return;
    const timer = setInterval(() => {
      void (async () => {
        try {
          const active = await localLlmApi.judgeActive();
          const progress = active.find((item) => item.jobId === judgeJob.jobId);
          if (progress) {
            setJudgeJob((previous) =>
              previous
                ? { ...previous, done: progress.done, total: progress.total, note: progress.note }
                : previous,
            );
            return;
          }
          const verdicts = await localLlmApi.judgeVerdicts(judgeJob.jobId);
          const byKey = new Map(verdicts.map((event) => [event.key, event.verdict as JudgeVerdict]));
          setRun((previous) => {
            if (!previous || previous.id !== judgeJob.runId) return previous;
            const updated: WritingBenchRun = {
              ...previous,
              pairs: previous.pairs.map((pair) =>
                byKey.has(pair.id) ? { ...pair, judge: byKey.get(pair.id) ?? null } : pair,
              ),
            };
            void localLlmApi.wbenchSave(updated).catch(() => undefined);
            return updated;
          });
          setJudgeJob(null);
        } catch {
          setJudgeJob(null);
          setError('读取评审结果失败');
        }
      })();
    }, 1500);
    return () => clearInterval(timer);
  }, [judgeJob, setError, setRun]);

  return { judgeJob, startJudge, stopJudge };
}
