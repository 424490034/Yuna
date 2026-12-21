/**
 * 写作基准运行详情：进度、候选 Elo 分数、输出列表与成对投票。
 */
import type { ReactElement } from 'react';
import { Button } from 'antd';
import styled from 'styled-components';
import type {
  BenchOutput,
  BenchVote,
  WritingBenchRun,
} from '../../../../../../../../shared/localLlm/writingBench';
import { scores } from '../../../../../../../../shared/localLlm/writingBench';
import { localLlmTheme as theme } from '../../theme/localLlmTheme';

// 行
const Row = styled.div`
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
  margin-bottom: 8px;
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
  margin-bottom: 8px;
  display: flex;
  flex-direction: column;
  gap: 4px;
`;

// 输出文本
const Prose = styled.div`
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  color: ${theme.textPrimary};
  font-size: var(--void-font-size-xs);
  line-height: 1.7;
  max-height: 200px;
  overflow-y: auto;
`;

// 表格
const Table = styled.table`
  width: 100%;
  border-collapse: collapse;
  font-size: var(--void-font-size-xs);
  color: ${theme.textPrimary};
  margin-bottom: 8px;

  th,
  td {
    text-align: left;
    padding: 4px 6px;
    border-bottom: 1px solid ${theme.borderSoft};
  }

  th {
    color: ${theme.textMuted};
    font-weight: var(--void-font-weight-medium);
  }
`;

// 运行详情属性
interface WbenchRunViewProps {
  run: WritingBenchRun;
  busy: boolean;
  onStart: () => void;
  onStop: () => void;
  onDelete: () => void;
  onVote: (pairId: string, vote: BenchVote) => void;
}

// 运行详情
export function WbenchRunView(props: WbenchRunViewProps): ReactElement {
  const { run } = props;
  const done = run.outputs.filter((o) => o.status === 'done' || o.status === 'failed').length;
  const running = run.status === 'running';
  const byKey = new Map(run.outputs.map((output) => [output.key, output]));
  const promptOf = (promptId: string): string =>
    run.prompts.find((prompt) => prompt.id === promptId)?.title ?? promptId;
  const candidateOf = (candidateId: string): string =>
    run.candidates.find((candidate) => candidate.id === candidateId)?.label ?? candidateId;
  const scoreRows = scores(run, 'you');
  const outputLabel = (output: BenchOutput | undefined): string =>
    output ? `${promptOf(output.promptId)} · ${candidateOf(output.candidateId)} · 种子 ${output.seed}` : '';

  return (
    <div>
      <Row>
        <strong>{run.label}</strong>
        <Hint>
          {running ? '运行中' : run.status === 'done' ? '已完成' : run.status === 'stopped' ? '已停止' : '待开始'} · {done}/
          {run.outputs.length} 条输出 · {run.pairs.length} 对
        </Hint>
        {running ? (
          <Button size="small" danger onClick={props.onStop}>
            停止
          </Button>
        ) : (
          <Button size="small" type="primary" loading={props.busy} onClick={props.onStart}>
            开始 / 继续
          </Button>
        )}
        <Button size="small" danger loading={props.busy} onClick={props.onDelete}>
          删除运行
        </Button>
      </Row>
      <Table>
        <thead>
          <tr>
            <th>候选</th>
            <th>Elo</th>
            <th>胜 / 负 / 平</th>
            <th>票数</th>
          </tr>
        </thead>
        <tbody>
          {scoreRows.map((row) => (
            <tr key={row.candidateId}>
              <td>{candidateOf(row.candidateId)}</td>
              <td>{Math.round(row.rating)}</td>
              <td>
                {row.wins} / {row.losses} / {row.ties}
              </td>
              <td>{row.votes}</td>
            </tr>
          ))}
        </tbody>
      </Table>
      {run.pairs.length > 0 ? <Hint>成对投票（同提示词、同种子）：</Hint> : null}
      {run.pairs.map((pair) => (
        <Card key={pair.id}>
          <Hint>
            {promptOf(pair.promptId)} · 种子 {pair.seed}
          </Hint>
          <Hint>A：{outputLabel(byKey.get(pair.a))}</Hint>
          <Prose>{byKey.get(pair.a)?.text || '（无输出）'}</Prose>
          <Hint>B：{outputLabel(byKey.get(pair.b))}</Hint>
          <Prose>{byKey.get(pair.b)?.text || '（无输出）'}</Prose>
          <Row>
            {(['a', 'b', 'tie', 'skip'] as BenchVote[]).map((vote) => (
              <Button
                key={vote}
                size="small"
                type={pair.vote === vote ? 'primary' : 'default'}
                onClick={() => props.onVote(pair.id, vote)}
              >
                {vote === 'a' ? 'A 更好' : vote === 'b' ? 'B 更好' : vote === 'tie' ? '平局' : '跳过'}
              </Button>
            ))}
          </Row>
        </Card>
      ))}
      <Hint>输出：</Hint>
      {run.outputs.map((output) => (
        <Card key={output.key}>
          <Hint>
            {promptOf(output.promptId)} · {candidateOf(output.candidateId)} · 种子 {output.seed} ·{' '}
            {output.status === 'done' ? '完成' : output.status === 'failed' ? '失败' : output.status === 'running' ? '生成中' : '等待'}
            {output.ms !== null ? ` · ${output.ms}ms` : ''}
          </Hint>
          {output.error ? <Hint>{output.error}</Hint> : null}
          <Prose>{output.text || '（尚无文本）'}</Prose>
        </Card>
      ))}
    </div>
  );
}
