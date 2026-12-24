/**
 * Dataset 运行详情：状态与进度、开始 / 停止、逐条输出评审（保留 / 拒绝 / 编辑 / 重试）与导出。
 */
import { useState } from 'react';
import type { ReactElement } from 'react';
import { Button, Input, Popconfirm } from 'antd';
import styled from 'styled-components';
import type {
  DatasetItem,
  DatasetRun,
  DatasetVerdict,
} from '../../../../../../../../shared/localLlm/dataset';
import { itemText } from '../../../../../../../../shared/localLlm/dataset';
import { localLlmTheme as theme } from '../../theme/localLlmTheme';

// 行
const Row = styled.div`
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
`;

// 提示
const Hint = styled.div`
  color: ${theme.textMuted};
  font-size: var(--void-font-size-xs);
  line-height: 1.6;
`;

// 卡片
const Card = styled.div`
  border: 1px solid ${theme.borderSoft};
  border-radius: var(--void-radius-sm);
  background: ${theme.panel};
  padding: 8px 10px;
  display: flex;
  flex-direction: column;
  gap: 6px;
`;

// 卡片头
const CardHead = styled.div`
  display: flex;
  align-items: center;
  gap: 8px;
  color: ${theme.textMuted};
  font-size: var(--void-font-size-xs);
`;

// 状态标签
const StateChip = styled.span<{ $tone: string }>`
  border-radius: 999px;
  padding: 1px 8px;
  font-size: var(--void-font-size-xs);
  color: ${(p) => (p.$tone === 'ok' ? theme.success : p.$tone === 'bad' ? theme.danger : theme.textMuted)};
  border: 1px solid ${theme.borderSoft};
`;

// 状态中文
const STATE_LABELS: Record<DatasetItem['state'], string> = {
  pending: '等待',
  running: '生成中',
  done: '完成',
  error: '错误',
  stopped: '已停止',
};

// 运行详情属性
interface DatasetRunViewProps {
  run: DatasetRun;
  busy: boolean;
  exportResult: string | null;
  onStart: () => void;
  onStop: (now: boolean) => void;
  onMark: (itemId: string, patch: { verdict?: DatasetVerdict; edited?: string | null }) => Promise<boolean>;
  onRetry: (itemIds: string[]) => void;
  onExport: (undecided: boolean) => void;
  onDelete: () => void;
}

// 运行详情
export function DatasetRunView(props: DatasetRunViewProps): ReactElement {
  // 编辑中的文本
  const [editing, setEditing] = useState<Record<string, string>>({});
  const { run } = props;
  const done = run.items.filter((item) => item.state === 'done' || item.state === 'error').length;
  const running = run.status === 'running' || run.status === 'waiting';
  const hasPending = run.items.some((item) => item.state === 'pending' || item.state === 'stopped');

  // 编辑值
  const valueOf = (item: DatasetItem): string => editing[item.id] ?? item.edited ?? item.output;

  return (
    <div>
      <Row>
        <strong>{run.title}</strong>
        <Hint>
          {run.status === 'running'
            ? '运行中'
            : run.status === 'waiting'
              ? '等待中'
              : run.status === 'done'
                ? '已完成'
                : '空闲'}{' '}
          · {done}/{run.items.length} 条
          {run.note ? ` · ${run.note}` : ''}
        </Hint>
        {running ? (
          <>
            <Button size="small" onClick={() => props.onStop(false)}>
              写完当前条后停止
            </Button>
            <Button size="small" danger onClick={() => props.onStop(true)}>
              立即停止
            </Button>
          </>
        ) : (
          <Button size="small" type="primary" loading={props.busy} disabled={!hasPending} onClick={props.onStart}>
            开始 / 继续
          </Button>
        )}
        <Button size="small" loading={props.busy} disabled={props.busy} onClick={() => props.onExport(false)}>
          导出保留项
        </Button>
        <Button size="small" loading={props.busy} disabled={props.busy} onClick={() => props.onExport(true)}>
          导出保留 + 未决
        </Button>
        <Popconfirm
          title="删除这次运行？"
          description="运行记录与输出会一起删除。"
          okText="删除"
          cancelText="取消"
          onConfirm={props.onDelete}
        >
          <Button size="small" danger loading={props.busy} disabled={props.busy}>
            删除运行
          </Button>
        </Popconfirm>
      </Row>
      {props.exportResult ? <Hint>{props.exportResult}</Hint> : null}
      {run.items.map((item) => (
        <Card key={item.id}>
          <CardHead>
            <StateChip $tone={item.state === 'done' ? 'ok' : item.state === 'error' ? 'bad' : 'muted'}>
              {STATE_LABELS[item.state]}
            </StateChip>
            <span>
              输入 #{item.input + 1} · {item.modelId} · 采样 {item.sample + 1}
            </span>
            {item.verdict ? <span>{item.verdict === 'keep' ? '已保留' : '已拒绝'}</span> : null}
          </CardHead>
          {item.error ? <Hint>{item.error}</Hint> : null}
          {item.state === 'done' || item.edited !== null ? (
            <Input.TextArea
              rows={3}
              value={valueOf(item)}
              onChange={(event) => setEditing((prev) => ({ ...prev, [item.id]: event.target.value }))}
              onBlur={() => {
                if (editing[item.id] !== undefined) {
                  const draft = editing[item.id];
                  // 保存成功后才清本地草稿；失败时保留草稿避免丢字
                  void props.onMark(item.id, { edited: draft }).then((ok) => {
                    if (ok) {
                      setEditing((prev) => {
                        const next = { ...prev };
                        delete next[item.id];
                        return next;
                      });
                    }
                  });
                }
              }}
            />
          ) : (
            <Hint>{item.state === 'running' ? '正在生成…' : '尚无输出'}</Hint>
          )}
          <Row>
            <Button
              size="small"
              type={item.verdict === 'keep' ? 'primary' : 'default'}
              disabled={item.state !== 'done'}
              onClick={() => props.onMark(item.id, { verdict: item.verdict === 'keep' ? null : 'keep' })}
            >
              保留
            </Button>
            <Button
              size="small"
              danger={item.verdict === 'reject'}
              disabled={item.state !== 'done'}
              onClick={() => props.onMark(item.id, { verdict: item.verdict === 'reject' ? null : 'reject' })}
            >
              拒绝
            </Button>
            <Button
              size="small"
              disabled={item.state === 'running' || running}
              onClick={() => props.onRetry([item.id])}
            >
              重试
            </Button>
            <Hint>有效文本：{itemText(item) ? '有' : '无'}</Hint>
          </Row>
        </Card>
      ))}
    </div>
  );
}
