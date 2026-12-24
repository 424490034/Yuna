/**
 * 写作基准运行详情：进度、候选 Elo 分数、输出列表与成对投票。
 */
import { useState } from 'react';
import type { ReactElement } from 'react';
import { Button, Input, Select, Switch } from 'antd';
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

// 评审模型选择框
const JudgeModelBox = styled.div`
  min-width: 200px;
`;

// 评审标准输入框
const CriteriaBox = styled.div`
  min-width: 240px;
  flex: 1;
`;

// 运行详情属性
interface WbenchRunViewProps {
  run: WritingBenchRun;
  busy: boolean;
  onStart: () => void;
  onStop: () => void;
  onDelete: () => void;
  onVote: (pairId: string, vote: BenchVote) => void;
  // 评审模型选项
  models: { id: string; name: string }[];
  // 正在进行的评审
  judgeProgress: { done: number; total: number; note: string | null } | null;
  judgeStarting?: boolean;
  onJudge: (modelId: string, criteria: string, bothOrders: boolean) => void;
  onStopJudge: () => void;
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
  const judgeRows = scores(run, 'judge');
  const judgeRating = new Map(judgeRows.map((row) => [row.candidateId, row.rating]));
  // 评审模型
  const [judgeModel, setJudgeModel] = useState('');
  // 评审标准
  const [criteria, setCriteria] = useState('');
  // 正反各问一次
  const [bothOrders, setBothOrders] = useState(true);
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
            <th>评审 Elo</th>
            <th>胜 / 负 / 平</th>
            <th>票数</th>
          </tr>
        </thead>
        <tbody>
          {scoreRows.map((row) => (
            <tr key={row.candidateId}>
              <td>{candidateOf(row.candidateId)}</td>
              <td>{Math.round(row.rating)}</td>
              <td>{Math.round(judgeRating.get(row.candidateId) ?? 1000)}</td>
              <td>
                {row.wins} / {row.losses} / {row.ties}
              </td>
              <td>{row.votes}</td>
            </tr>
          ))}
        </tbody>
      </Table>
      <Card>
        <strong>评审模型裁决</strong>
        <Hint>
          让一个模型读同一任务的两个回答并判断哪个更好（可正反各问一次，不一致按平局）。评审结果与你的投票分开保存。
        </Hint>
        <Row>
          <JudgeModelBox>
            <Select
              size="small"
              value={judgeModel || undefined}
              placeholder="评审模型"
              options={props.models.map((model) => ({ value: model.id, label: model.name }))}
              onChange={(value: string) => setJudgeModel(value)}
            />
          </JudgeModelBox>
          <CriteriaBox>
            <Input
              size="small"
              value={criteria}
              placeholder="评审标准（留空 = 默认）"
              onChange={(event) => setCriteria(event.target.value)}
            />
          </CriteriaBox>
          <Hint>正反两次</Hint>
          <Switch size="small" checked={bothOrders} onChange={setBothOrders} />
          <Button
            size="small"
            type="primary"
            loading={props.judgeStarting}
            disabled={!judgeModel || props.judgeProgress !== null || props.judgeStarting}
            onClick={() => props.onJudge(judgeModel, criteria, bothOrders)}
          >
            开始评审
          </Button>
          {props.judgeProgress ? (
            <Button size="small" danger onClick={props.onStopJudge}>
              停止评审
            </Button>
          ) : null}
        </Row>
        {props.judgeProgress ? (
          <Hint>
            评审中 {props.judgeProgress.done}/{props.judgeProgress.total}
            {props.judgeProgress.note ? ` · ${props.judgeProgress.note}` : ''}
          </Hint>
        ) : null}
      </Card>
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
          {pair.judge ? (
            <Hint>
              评审：{pair.judge.winner === 'a' ? 'A 更好' : pair.judge.winner === 'b' ? 'B 更好' : '平局'}
              {pair.judge.reason ? ` — ${pair.judge.reason}` : ''}
              {pair.judge.consistent === false ? '（正反不一致，按平局）' : ''}
            </Hint>
          ) : null}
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
