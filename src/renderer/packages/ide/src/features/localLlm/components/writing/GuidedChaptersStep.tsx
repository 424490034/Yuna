/**
 * 写作向导第二步：幕规划与章节规划。
 */
import type { ReactElement } from 'react';
import { Button } from 'antd';
import type {
  WritingChapterProposal,
  WritingGuidedState,
} from '../../../../../../../../shared/localLlm/writing';
import { Hint, Proposal, Row } from './writingGuidedDialogStyled';

// 章节步属性
interface GuidedChaptersStepProps {
  guided: WritingGuidedState;
  acts: { title: string; intent: string }[];
  chapters: WritingChapterProposal[] | null;
  busy: boolean;
  onPlanActs: () => void;
  onClearActs: () => void;
  onPlanChapters: () => void;
  onAdopt: () => void;
}

// 幕与章节规划步
export function GuidedChaptersStep(props: GuidedChaptersStepProps): ReactElement {
  const { guided, acts } = props;
  return (
    <>
      <Row>
        <Button size="small" loading={props.busy} disabled={props.busy} onClick={props.onPlanActs}>
          先分幕（两阶段规划）
        </Button>
        <Button
          size="small"
          disabled={props.busy || (acts.length === 0 && (guided.acts ?? []).length === 0)}
          onClick={props.onClearActs}
        >
          清除幕
        </Button>
      </Row>
      {(acts.length ? acts : guided.acts ?? []).map((act, index) => (
        <Proposal key={`${act.title}-${index}`}>{`第 ${index + 1} 幕 ${act.title}：${act.intent}`}</Proposal>
      ))}
      <Row>
        <Button loading={props.busy} disabled={props.busy} onClick={props.onPlanChapters}>
          重新生成章节规划
        </Button>
        <Button
          type="primary"
          loading={props.busy}
          disabled={props.busy || !props.chapters || props.chapters.length === 0}
          onClick={props.onAdopt}
        >
          采用章节规划
        </Button>
      </Row>
      {props.chapters?.map((chapter, index) => (
        <Proposal key={`${chapter.title}-${index}`}>
          {chapter.title}：{chapter.summary}
        </Proposal>
      ))}
      <Hint>采用后会替换现有大纲章节（场景为空），然后进入场景规划。</Hint>
    </>
  );
}
