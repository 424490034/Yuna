/**
 * 写作基准工作区：左侧运行列表，右侧新建运行或运行详情（投票 / Elo / 输出）。
 */
import { useCallback, useEffect, useState } from 'react';
import type { ReactElement } from 'react';
import { Button } from 'antd';
import { PlusOutlined } from '@ant-design/icons';
import styled from 'styled-components';
import type {
  BenchCandidate,
  BenchPrompt,
  BenchRunEntry,
  BenchVote,
  WritingBenchRun,
} from '../../../../../../../../shared/localLlm/writingBench';
import { newRun } from '../../../../../../../../shared/localLlm/writingBench';
import { localLlmTheme as theme } from '../../theme/localLlmTheme';
import { localLlmApi } from '../../apis/localLlmApi';
import { WbenchNewRun } from './WbenchNewRun';
import { WbenchRunView } from './WbenchRunView';

// 容器
const Wrap = styled.div`
  flex: 1;
  min-height: 0;
  display: flex;
`;

// 左侧列表
const Side = styled.aside`
  width: 240px;
  flex-shrink: 0;
  border-right: 1px solid ${theme.borderSoft};
  display: flex;
  flex-direction: column;
  min-height: 0;
`;

// 左侧头部
const SideHead = styled.div`
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 10px 12px;
  border-bottom: 1px solid ${theme.borderSoft};
`;

// 侧栏标题
const SideTitle = styled.div`
  flex: 1;
  color: ${theme.textPrimary};
  font-size: var(--void-font-size-sm);
  font-weight: var(--void-font-weight-semibold);
`;

// 列表
const List = styled.div`
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 8px;
  display: flex;
  flex-direction: column;
  gap: 4px;
`;

// 列表项
const ListItem = styled.button<{ $active: boolean }>`
  border: none;
  text-align: left;
  cursor: pointer;
  padding: 6px 8px;
  border-radius: var(--void-radius-sm);
  background: ${(p) => (p.$active ? theme.selected : 'transparent')};
  color: ${(p) => (p.$active ? theme.accent : theme.textPrimary)};
  font-size: var(--void-font-size-xs);
  display: flex;
  flex-direction: column;
`;

// 列表项次要文字
const ListMeta = styled.span`
  color: ${theme.textMuted};
  font-size: var(--void-font-size-xs);
`;

// 右侧主体
const Main = styled.div`
  flex: 1;
  min-width: 0;
  min-height: 0;
  overflow-y: auto;
  padding: 16px 20px;
`;

// 提示
const Hint = styled.div`
  color: ${theme.textMuted};
  font-size: var(--void-font-size-xs);
`;

// 写作基准工作区
export function WbenchWorkspace(): ReactElement {
  // 运行列表
  const [list, setList] = useState<BenchRunEntry[]>([]);
  // 当前运行
  const [run, setRun] = useState<WritingBenchRun | null>(null);
  // 模型选项
  const [models, setModels] = useState<{ id: string; name: string }[]>([]);
  // 忙碌
  const [busy, setBusy] = useState(false);
  // 错误
  const [error, setError] = useState<string | null>(null);
  // 正在进行的评审
  const [judgeJob, setJudgeJob] = useState<{
    jobId: string;
    runId: string;
    done: number;
    total: number;
    note: string | null;
  } | null>(null);

  // 刷新列表
  const refreshList = useCallback(async () => {
    try {
      setList(await localLlmApi.wbenchList());
    } catch {
      setError('无法读取写作基准列表');
    }
  }, []);

  // 打开时读取列表与模型
  useEffect(() => {
    void refreshList();
    void localLlmApi
      .adventureModels()
      .then((items) => setModels(items.map((item) => ({ id: item.id, name: item.name }))))
      .catch(() => undefined);
  }, [refreshList]);

  // 运行中轮询
  useEffect(() => {
    if (!run || run.status !== 'running') return;
    const id = run.id;
    const timer = setInterval(() => {
      void localLlmApi
        .wbenchGet(id)
        .then((next) => setRun(next))
        .catch(() => undefined);
    }, 1000);
    return () => clearInterval(timer);
  }, [run]);

  // 打开一个运行
  const openRun = useCallback(async (id: string) => {
    try {
      setRun(await localLlmApi.wbenchGet(id));
      setError(null);
    } catch {
      setError('无法读取这次运行');
    }
  }, []);

  // 新建并开始
  const create = useCallback(
    async (input: {
      label: string;
      prompts: BenchPrompt[];
      candidates: BenchCandidate[];
      seeds: number[];
      maxTokens: number;
    }) => {
      setBusy(true);
      setError(null);
      try {
        const created = newRun(
          input,
          new Date().toISOString(),
          `wbench-${Date.now().toString(36)}`,
        );
        const saved = await localLlmApi.wbenchSave(created);
        setRun(await localLlmApi.wbenchStart(saved.id));
        await refreshList();
      } catch {
        setError('创建写作基准失败');
      } finally {
        setBusy(false);
      }
    },
    [refreshList],
  );

  // 开始 / 继续
  const start = useCallback(async () => {
    if (!run) return;
    setBusy(true);
    try {
      setRun(await localLlmApi.wbenchStart(run.id));
    } catch {
      setError('无法开始运行');
    } finally {
      setBusy(false);
    }
  }, [run]);

  // 停止
  const stop = useCallback(async () => {
    if (!run) return;
    try {
      await localLlmApi.wbenchStop(run.id);
    } catch {
      setError('无法停止运行');
    }
  }, [run]);

  // 删除
  const remove = useCallback(async () => {
    if (!run) return;
    setBusy(true);
    try {
      await localLlmApi.wbenchDelete(run.id);
      setRun(null);
      await refreshList();
    } catch {
      setError('无法删除这次运行');
    } finally {
      setBusy(false);
    }
  }, [refreshList, run]);

  // 投票
  const vote = useCallback(
    async (pairId: string, value: BenchVote) => {
      if (!run) return;
      const next: WritingBenchRun = {
        ...run,
        pairs: run.pairs.map((pair) =>
          pair.id === pairId
            ? { ...pair, vote: pair.vote === value ? null : value, votedAt: new Date().toISOString() }
            : pair,
        ),
      };
      try {
        setRun(await localLlmApi.wbenchSave(next));
      } catch {
        setError('无法保存投票');
      }
    },
    [run],
  );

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
    [judgeJob, run],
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
  }, [judgeJob]);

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
          const byKey = new Map(verdicts.map((event) => [event.key, event.verdict]));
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
  }, [judgeJob]);

  return (
    <Wrap>
      <Side>
        <SideHead>
          <SideTitle>写作基准</SideTitle>
          <Button
            size="small"
            type="text"
            shape="circle"
            icon={<PlusOutlined />}
            title="新建运行"
            aria-label="新建运行"
            onClick={() => setRun(null)}
          />
        </SideHead>
        <List>
          {list.length === 0 ? <Hint>还没有运行。</Hint> : null}
          {list.map((entry) =>
            entry.ok ? (
              <ListItem
                key={entry.run.id}
                type="button"
                $active={run?.id === entry.run.id}
                onClick={() => void openRun(entry.run.id)}
              >
                <span>{entry.run.label}</span>
                <ListMeta>
                  {entry.run.outputs.length} 条输出 · {entry.run.pairs.length} 对
                </ListMeta>
              </ListItem>
            ) : (
              <ListItem key={entry.id} type="button" $active={false} onClick={() => undefined}>
                <span>{entry.id}</span>
                <ListMeta>{entry.problem}</ListMeta>
              </ListItem>
            ),
          )}
        </List>
      </Side>
      <Main>
        {error ? <Hint>{error}</Hint> : null}
        {run ? (
          <WbenchRunView
            run={run}
            busy={busy}
            onStart={() => void start()}
            onStop={() => void stop()}
            onDelete={() => void remove()}
            onVote={(pairId, value) => void vote(pairId, value)}
            models={models}
            judgeProgress={
              judgeJob
                ? { done: judgeJob.done, total: judgeJob.total, note: judgeJob.note }
                : null
            }
            onJudge={(modelId, criteria, bothOrders) => void startJudge(modelId, criteria, bothOrders)}
            onStopJudge={() => void stopJudge()}
          />
        ) : (
          <WbenchNewRun models={models} busy={busy} onCreate={(input) => void create(input)} />
        )}
      </Main>
    </Wrap>
  );
}
