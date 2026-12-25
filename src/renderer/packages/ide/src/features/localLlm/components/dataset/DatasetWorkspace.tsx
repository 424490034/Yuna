import { Eyebrow, ViewTitle } from '../../theme/plinthShell.styles';
import { PageCanvas, PageHeader, HeadTitleBox, MetaLine, HeadActions, CardGrid, PlinthCard } from '../plinth/plinthPage.styles';
/**
 * Dataset 工作区：左侧运行列表，右侧新建运行表单或运行详情。
 */
import { useCallback, useEffect, useState } from 'react';
import type { ReactElement } from 'react';
import { Button } from 'antd';
import { PlusOutlined } from '@ant-design/icons';
import type {
  DatasetCreate,
  DatasetRun,
  DatasetSummary,
  DatasetVerdict,
} from '../../../../../../../../shared/localLlm/dataset';
import { localLlmApi } from '../../apis/localLlmApi';
import { DatasetNewRun, type DatasetModelOption } from './DatasetNewRun';
import { DatasetRunView } from './DatasetRunView';
import { SideHead, SideTitle, List, ListItem, ListMeta, Main, Hint } from './datasetWorkspaceStyled';
import { useLocalLlmT } from '../../i18n/useLocalLlmT';

// Dataset 工作区
export function DatasetWorkspace(): ReactElement {
  // 当前语言的翻译函数
  const t = useLocalLlmT();
  // 运行列表
  const [list, setList] = useState<DatasetSummary[]>([]);
  // 当前运行
  const [run, setRun] = useState<DatasetRun | null>(null);
  // 模型选项
  const [models, setModels] = useState<DatasetModelOption[]>([]);
  // 忙碌
  const [busy, setBusy] = useState(false);
  // 错误
  const [error, setError] = useState<string | null>(null);
  // 导出结果
  const [exportResult, setExportResult] = useState<{ train: number; pairs: number; outDir: string } | null>(null);

  // 刷新列表
  const refreshList = useCallback(async () => {
    try {
      setList(await localLlmApi.datasetList());
    } catch {
      setError('llm.无法读取数据集列表');
    }
  }, []);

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
    if (!run || (run.status !== 'running' && run.status !== 'waiting')) return;
    const id = run.id;
    const timer = setInterval(() => {
      void localLlmApi
        .datasetGet(id)
        .then((next) => setRun(next))
        .catch(() => undefined);
    }, 1000);
    return () => clearInterval(timer);
  }, [run]);

  // 打开一个运行
  const openRun = useCallback(async (id: string) => {
    try {
      setRun(await localLlmApi.datasetGet(id));
      setExportResult(null);
      setError(null);
    } catch {
      setError('llm.无法读取这次运行');
    }
  }, []);

  // 新建并开始
  const createRun = useCallback(
    async (req: DatasetCreate) => {
      setBusy(true);
      setError(null);
      try {
        const created = await localLlmApi.datasetCreate(req);
        setRun(await localLlmApi.datasetStart(created.id));
        await refreshList();
      } catch {
        setError('llm.创建运行失败（检查名称、输入、模板与模型）');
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
      setRun(await localLlmApi.datasetStart(run.id));
    } catch {
      setError('llm.无法开始运行');
    } finally {
      setBusy(false);
    }
  }, [run]);

  // 停止
  const stop = useCallback(
    async (now: boolean) => {
      if (!run) return;
      try {
        await localLlmApi.datasetStop(run.id, now);
      } catch {
        setError('llm.无法停止运行');
      }
    },
    [run],
  );

  // 评审 / 编辑
  const mark = useCallback(
    async (itemId: string, patch: { verdict?: DatasetVerdict; edited?: string | null }): Promise<boolean> => {
      if (!run) return false;
      try {
        const item = await localLlmApi.datasetMark(run.id, itemId, patch);
        setRun((previous) =>
          previous
            ? { ...previous, items: previous.items.map((x) => (x.id === itemId ? item : x)) }
            : previous,
        );
        // 评审后同步左侧列表的保留/拒绝计数
        await refreshList();
        return true;
      } catch {
        setError('llm.无法保存评审');
        return false;
      }
    },
    [refreshList, run],
  );

  // 重试
  const retry = useCallback(
    async (itemIds: string[]) => {
      if (!run) return;
      try {
        setRun(await localLlmApi.datasetRetry(run.id, itemIds));
      } catch {
        setError('llm.无法重试');
      }
    },
    [run],
  );

  // 导出
  const exportRun = useCallback(
    async (undecided: boolean) => {
      if (!run) return;
      setBusy(true);
      try {
        const result = await localLlmApi.datasetExport(run.id, undecided);
        setExportResult(
          { train: result.train, pairs: result.pairs, outDir: result.outDir },
        );
      } catch {
        setError('llm.导出失败');
      } finally {
        setBusy(false);
      }
    },
    [run],
  );

  // 删除当前运行
  const removeRun = useCallback(async () => {
    if (!run) return;
    setBusy(true);
    try {
      await localLlmApi.datasetDelete(run.id);
      setRun(null);
      await refreshList();
    } catch {
      setError('llm.无法删除这次运行');
    } finally {
      setBusy(false);
    }
  }, [refreshList, run]);

  return (
    <PageCanvas>
      <PageHeader>
        <HeadTitleBox>
          <Eyebrow>{t('llm.数据工坊 · 样本生成与评审')}</Eyebrow>
          <ViewTitle>{t('llm.数据集')}</ViewTitle>
          <MetaLine>{t('llm.生成候选问答与偏好样本，评审保留或拒绝后导出训练数据。')}</MetaLine>
        </HeadTitleBox>
        <HeadActions>
          <Button type="primary" icon={<PlusOutlined />} onClick={() => {
            setRun(null);
            setExportResult(null);
          }}>{t('llm.新建运行')}</Button>
        </HeadActions>
      </PageHeader>
      <CardGrid $template="310px minmax(0, 1fr)">
        <PlinthCard>
          <SideHead>
            <SideTitle>{t('llm.Datasets')}</SideTitle>
          </SideHead>
          <List>

          {list.length === 0 ? <Hint>{t('llm.还没有运行。')}</Hint> : null}
          {list.map((item) => (
            <ListItem
              key={item.id}
              type="button"
              $active={run?.id === item.id}
              onClick={() => void openRun(item.id)}
            >
              <span>{item.title}</span>
              <ListMeta>
                {t('llm.{{p0}}/{{p1}} 条 · 保留 {{p2}} · 拒绝 {{p3}}', {
                  p0: item.done,
                  p1: item.total,
                  p2: item.kept,
                  p3: item.rejected,
                })}
              </ListMeta>
            </ListItem>
          ))}
          </List>
        </PlinthCard>
        <Main>

        {error ? <Hint>{t(error)}</Hint> : null}
        {run ? (
          <DatasetRunView
            run={run}
            busy={busy}
            exportResult={
              exportResult
                ? t('llm.已导出 {{p0}} 条训练样本、{{p1}} 对偏好到 {{p2}}', {
                    p0: exportResult.train,
                    p1: exportResult.pairs,
                    p2: exportResult.outDir,
                  })
                : null
            }
            onStart={() => void start()}
            onStop={(now) => void stop(now)}
            onMark={(itemId, patch) => mark(itemId, patch)}
            onRetry={(itemIds) => void retry(itemIds)}
            onExport={(undecided) => void exportRun(undecided)}
            onDelete={() => void removeRun()}
          />
        ) : (
          <DatasetNewRun
            models={models}
            busy={busy}
            error={null}
            onCreate={(req) => void createRun(req)}
          />
        )}
        </Main>
      </CardGrid>
    </PageCanvas>
  );
}
