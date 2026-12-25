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
import { useLocalLlmT } from '../../i18n/useLocalLlmT';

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
  padding: 14px 16px;
  display: flex;
  flex-direction: column;
  gap: 10px;
`;

// 运行详情纵向区块
const RunStack = styled.div`
  display: flex;
  flex-direction: column;
  gap: 16px;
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
  // 当前语言的翻译函数
  const t = useLocalLlmT();
  // 编辑中的文本
  const [editing, setEditing] = useState<Record<string, string>>({});
  const { run } = props;
  const done = run.items.filter((item) => item.state === 'done' || item.state === 'error').length;
  const running = run.status === 'running' || run.status === 'waiting';
  const hasPending = run.items.some((item) => item.state === 'pending' || item.state === 'stopped');

  // 编辑值
  const valueOf = (item: DatasetItem): string => editing[item.id] ?? item.edited ?? item.output;

  return (
    <RunStack>
      <Row>
        <strong>{run.title}</strong>
        <Hint>
          {run.status === 'running'
            ? t('llm.运行中')
            : run.status === 'waiting'
              ? t('llm.等待中')
              : run.status === 'done'
                ? t('llm.已完成')
                : t('llm.空闲')}{' '}
          · {t('llm.{{p0}}/{{p1}} 条', { p0: done, p1: run.items.length })}
          {run.note ? ` · ${run.note}` : ''}
        </Hint>
        {running ? (
          <>
            <Button size="small" onClick={() => props.onStop(false)}>
              {t('llm.写完当前条后停止')}
            </Button>
            <Button size="small" danger onClick={() => props.onStop(true)}>
              {t('llm.立即停止')}
            </Button>
          </>
        ) : (
          <Button size="small" type="primary" loading={props.busy} disabled={!hasPending} onClick={props.onStart}>
            {t('llm.开始 / 继续')}
          </Button>
        )}
        <Button size="small" loading={props.busy} disabled={props.busy} onClick={() => props.onExport(false)}>
          {t('llm.导出保留项')}
        </Button>
        <Button size="small" loading={props.busy} disabled={props.busy} onClick={() => props.onExport(true)}>
          {t('llm.导出保留 + 未决')}
        </Button>
        <Popconfirm
          title={t('llm.删除这次运行？')}
          description={t('llm.运行记录与输出会一起删除。')}
          okText={t('llm.删除')}
          cancelText={t('llm.取消')}
          onConfirm={props.onDelete}
        >
          <Button size="small" danger loading={props.busy} disabled={props.busy}>
            {t('llm.删除运行')}
          </Button>
        </Popconfirm>
      </Row>
      {props.exportResult ? <Hint>{props.exportResult}</Hint> : null}
      {run.items.map((item) => (
        <Card key={item.id}>
          <CardHead>
            <StateChip $tone={item.state === 'done' ? 'ok' : item.state === 'error' ? 'bad' : 'muted'}>
              {t('llm.' + STATE_LABELS[item.state])}
            </StateChip>
            <span>
              {t('llm.输入 #{{p0}} · {{p1}} · 采样 {{p2}}', {
                p0: item.input + 1,
                p1: item.modelId,
                p2: item.sample + 1,
              })}
            </span>
            {item.verdict ? <span>{item.verdict === 'keep' ? t('llm.已保留') : t('llm.已拒绝')}</span> : null}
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
            <Hint>{item.state === 'running' ? t('llm.正在生成…') : t('llm.尚无输出')}</Hint>
          )}
          <Row>
            <Button
              size="small"
              type={item.verdict === 'keep' ? 'primary' : 'default'}
              disabled={item.state !== 'done'}
              onClick={() => props.onMark(item.id, { verdict: item.verdict === 'keep' ? null : 'keep' })}
            >
              {t('llm.保留')}
            </Button>
            <Button
              size="small"
              danger={item.verdict === 'reject'}
              disabled={item.state !== 'done'}
              onClick={() => props.onMark(item.id, { verdict: item.verdict === 'reject' ? null : 'reject' })}
            >
              {t('llm.拒绝')}
            </Button>
            <Button
              size="small"
              disabled={item.state === 'running' || running}
              onClick={() => props.onRetry([item.id])}
            >
              {t('llm.重试')}
            </Button>
            <Hint>
              {t('llm.有效文本：{{p0}}', { p0: itemText(item) ? t('llm.有') : t('llm.无') })}
            </Hint>
          </Row>
        </Card>
      ))}
    </RunStack>
  );
}
