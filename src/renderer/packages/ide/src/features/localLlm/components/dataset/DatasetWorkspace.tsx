/**
 * Dataset 工作区：左侧运行列表，右侧新建运行表单或运行详情。
 */
import { useCallback, useEffect, useState } from 'react';
import type { ReactElement } from 'react';
import { Button } from 'antd';
import { PlusOutlined } from '@ant-design/icons';
import styled from 'styled-components';
import type {
  DatasetCreate,
  DatasetRun,
  DatasetSummary,
  DatasetVerdict,
} from '../../../../../../../../shared/localLlm/dataset';
import { localLlmTheme as theme } from '../../theme/localLlmTheme';
import { localLlmApi } from '../../apis/localLlmApi';
import { DatasetNewRun, type DatasetModelOption } from './DatasetNewRun';
import { DatasetRunView } from './DatasetRunView';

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
  gap: 2px;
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
  display: flex;
  flex-direction: column;
  gap: 12px;
`;

// 提示
const Hint = styled.div`
  color: ${theme.textMuted};
  font-size: var(--void-font-size-xs);
`;

// Dataset 工作区
export function DatasetWorkspace(): ReactElement {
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
  const [exportResult, setExportResult] = useState<string | null>(null);

  // 刷新列表
  const refreshList = useCallback(async () => {
    try {
      setList(await localLlmApi.datasetList());
    } catch {
      setError('无法读取数据集列表');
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
      setError('无法读取这次运行');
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
        setError('创建运行失败（检查名称、输入、模板与模型）');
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
      setError('无法开始运行');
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
        setError('无法停止运行');
      }
    },
    [run],
  );

  // 评审 / 编辑
  const mark = useCallback(
    async (itemId: string, patch: { verdict?: DatasetVerdict; edited?: string | null }) => {
      if (!run) return;
      try {
        const item = await localLlmApi.datasetMark(run.id, itemId, patch);
        setRun((previous) =>
          previous
            ? { ...previous, items: previous.items.map((x) => (x.id === itemId ? item : x)) }
            : previous,
        );
      } catch {
        setError('无法保存评审');
      }
    },
    [run],
  );

  // 重试
  const retry = useCallback(
    async (itemIds: string[]) => {
      if (!run) return;
      try {
        setRun(await localLlmApi.datasetRetry(run.id, itemIds));
      } catch {
        setError('无法重试');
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
          `已导出 ${result.train} 条训练样本、${result.pairs} 对偏好到 ${result.outDir}`,
        );
      } catch {
        setError('导出失败');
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
      setError('无法删除这次运行');
    } finally {
      setBusy(false);
    }
  }, [refreshList, run]);

  return (
    <Wrap>
      <Side>
        <SideHead>
          <SideTitle>Datasets</SideTitle>
          <Button
            size="small"
            type="text"
            shape="circle"
            icon={<PlusOutlined />}
            title="新建运行"
            aria-label="新建运行"
            onClick={() => {
              setRun(null);
              setExportResult(null);
            }}
          />
        </SideHead>
        <List>
          {list.length === 0 ? <Hint>还没有运行。</Hint> : null}
          {list.map((item) => (
            <ListItem
              key={item.id}
              type="button"
              $active={run?.id === item.id}
              onClick={() => void openRun(item.id)}
            >
              <span>{item.title}</span>
              <ListMeta>
                {item.done}/{item.total} 条 · 保留 {item.kept} · 拒绝 {item.rejected}
              </ListMeta>
            </ListItem>
          ))}
        </List>
      </Side>
      <Main>
        {error ? <Hint>{error}</Hint> : null}
        {run ? (
          <DatasetRunView
            run={run}
            busy={busy}
            exportResult={exportResult}
            onStart={() => void start()}
            onStop={(now) => void stop(now)}
            onMark={(itemId, patch) => void mark(itemId, patch)}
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
    </Wrap>
  );
}
