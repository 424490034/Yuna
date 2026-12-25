import { Eyebrow, ViewTitle } from '../../theme/plinthShell.styles';
import { PageCanvas, PageHeader, HeadTitleBox, MetaLine, HeadActions, CardGrid, PlinthCard } from '../plinth/plinthPage.styles';
/**
 * 写作基准工作区：左侧运行列表，右侧新建运行或运行详情（投票 / Elo / 输出）。
 */
import { useCallback, useEffect, useState } from 'react';
import type { ReactElement } from 'react';
import { Button } from 'antd';
import { PlusOutlined } from '@ant-design/icons';
import type {
  BenchCandidate,
  BenchPrompt,
  BenchRunEntry,
  BenchVote,
  WritingBenchRun,
} from '../../../../../../../../shared/localLlm/writingBench';
import { newRun } from '../../../../../../../../shared/localLlm/writingBench';
import { localLlmApi } from '../../apis/localLlmApi';
import { WbenchNewRun } from './WbenchNewRun';
import { WbenchRunView } from './WbenchRunView';
import { useWbenchJudge } from '../../hooks/useWbenchJudge';
import { useLocalLlmT } from '../../i18n/useLocalLlmT';
import { SideHead, SideTitle, List, ListItem, ListMeta, Main, Hint } from './wbenchWorkspaceStyled';

// 写作基准工作区
export function WbenchWorkspace(): ReactElement {
  // 翻译函数
  const t = useLocalLlmT();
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
  // 评审任务（含进度轮询与裁决回写）
  const { judgeJob, starting, startJudge, stopJudge } = useWbenchJudge({ run, setError, setRun });

  // 刷新列表
  const refreshList = useCallback(async () => {
    try {
      setList(await localLlmApi.wbenchList());
    } catch {
      setError(t('llm.无法读取写作基准列表'));
    }
  }, [t]);

  // 打开时读取列表与模型
  useEffect(() => {
    void refreshList();
    void Promise.all([
      localLlmApi.adventureModels().catch(() => []),
      localLlmApi
        .cloudState()
        .then((state) =>
          state.providers.flatMap((provider) =>
            provider.models
              .filter((model) => model.selected && model.available)
              .map((model) => ({
                id: model.key,
                name: `${model.displayName}（${provider.name}）`,
              })),
          ),
        )
        .catch(() => []),
    ]).then(([local, cloud]) =>
      setModels([
        ...local.map((item) => ({ id: item.id, name: item.name })),
        ...cloud.filter((item) => !local.some((entry) => entry.id === item.id)),
      ]),
    );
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
      setError(t('llm.无法读取这次运行'));
    }
  }, [t]);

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
        setError(t('llm.创建写作基准失败'));
      } finally {
        setBusy(false);
      }
    },
    [refreshList, t],
  );

  // 开始 / 继续
  const start = useCallback(async () => {
    if (!run) return;
    setBusy(true);
    try {
      setRun(await localLlmApi.wbenchStart(run.id));
    } catch {
      setError(t('llm.无法开始运行'));
    } finally {
      setBusy(false);
    }
  }, [run, t]);

  // 停止
  const stop = useCallback(async () => {
    if (!run) return;
    try {
      await localLlmApi.wbenchStop(run.id);
    } catch {
      setError(t('llm.无法停止运行'));
    }
  }, [run, t]);

  // 删除
  const remove = useCallback(async () => {
    if (!run) return;
    setBusy(true);
    try {
      await localLlmApi.wbenchDelete(run.id);
      setRun(null);
      await refreshList();
    } catch {
      setError(t('llm.无法删除这次运行'));
    } finally {
      setBusy(false);
    }
  }, [refreshList, run, t]);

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
        setError(t('llm.无法保存投票'));
      }
    },
    [run, t],
  );


  return (
    <PageCanvas>
      <PageHeader>
        <HeadTitleBox>
          <Eyebrow>{t('llm.基准对比 · 盲测投票')}</Eyebrow>
          <ViewTitle>{t('llm.写作基准')}</ViewTitle>
          <MetaLine>{t('llm.横向比较不同模型或参数写作输出，支持盲测投票与裁判模型评审。')}</MetaLine>
        </HeadTitleBox>
        <HeadActions>
          <Button type="primary" icon={<PlusOutlined />} onClick={() => {
            setRun(null);
          }}>{t('llm.新建运行')}</Button>
        </HeadActions>
      </PageHeader>
      <CardGrid $template="310px minmax(0, 1fr)">
        <PlinthCard>
          <SideHead>
            <SideTitle>{t('llm.写作基准')}</SideTitle>
          </SideHead>
          <List>

          {list.length === 0 ? <Hint>{t('llm.还没有运行。')}</Hint> : null}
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
                  {t('llm.{{p0}} 条输出 · {{p1}} 对', { p0: entry.run.outputs.length, p1: entry.run.pairs.length })}
                </ListMeta>
              </ListItem>
            ) : (
              <ListItem as="div" key={entry.id} $active={false}>
                <div>
                  <div>{entry.id}</div>
                  <ListMeta>{entry.problem}</ListMeta>
                </div>
                <Button
                  size="small"
                  danger
                  loading={busy}
                  onClick={() =>
                    void (async () => {
                      setBusy(true);
                      try {
                        await localLlmApi.wbenchDelete(entry.id);
                        await refreshList();
                      } catch {
                        setError(t('llm.删除损坏记录失败'));
                      } finally {
                        setBusy(false);
                      }
                    })()
                  }
                >
                  {t('llm.删除')}
                </Button>
              </ListItem>
            ),
          )}
          </List>
        </PlinthCard>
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
            judgeStarting={starting}
            onJudge={(modelId, criteria, bothOrders) => void startJudge(modelId, criteria, bothOrders)}
            onStopJudge={() => void stopJudge()}
          />
        ) : (
          <WbenchNewRun models={models} busy={busy} onCreate={(input) => void create(input)} />
        )}
        </Main>
      </CardGrid>
    </PageCanvas>
  );
}
