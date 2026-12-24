/**
 * Reverse Engineering 会话头部：返回、标题、工具数与目标 / 评定编辑。
 */
import type { ReactElement } from 'react';
import { Button, Input, Select } from 'antd';
import { ArrowLeftOutlined } from '@ant-design/icons';
import type { ReSession } from '../../../../../../../../shared/localLlm/re';
import { Header, Title, Hint } from './reWorkspaceStyled';
import { OUTCOME_OPTIONS } from './reWorkspaceHelpers';

// 会话头部属性
interface ReSessionHeaderProps {
  title: string;
  toolCount: number | null;
  targetText: string;
  goalText: string;
  outcome: ReSession['outcome'];
  onBack: () => void;
  onTarget: (value: string) => void;
  onTargetCommit: () => void;
  onGoal: (value: string) => void;
  onGoalCommit: () => void;
  onOutcome: (value: ReSession['outcome']) => void;
}

// 会话头部
export function ReSessionHeader(props: ReSessionHeaderProps): ReactElement {
  return (
    <Header>
      <Button
        type="text"
        shape="circle"
        size="small"
        icon={<ArrowLeftOutlined />}
        title="返回会话列表"
        aria-label="返回会话列表"
        onClick={props.onBack}
      />
      <Title>{props.title}</Title>
      <Hint>
        {props.toolCount === null
          ? ''
          : props.toolCount > 0
            ? `${props.toolCount} 个 REA 工具`
            : '无 REA 工具'}
      </Hint>
      <Input
        size="small"
        value={props.targetText}
        placeholder="目标文件/文件夹"
        onChange={(event) => props.onTarget(event.target.value)}
        onBlur={props.onTargetCommit}
      />
      <Input
        size="small"
        value={props.goalText}
        placeholder="目标说明"
        onChange={(event) => props.onGoal(event.target.value)}
        onBlur={props.onGoalCommit}
      />
      <Select size="small" value={props.outcome} options={OUTCOME_OPTIONS} onChange={props.onOutcome} />
    </Header>
  );
}
