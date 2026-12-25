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
import { useLocalLlmT } from '../../i18n/useLocalLlmT';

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
  // 翻译函数
  const t = useLocalLlmT();
  const { guided, acts } = props;
  return (
    <>
      <Row>
        <Button size="small" loading={props.busy} disabled={props.busy} onClick={props.onPlanActs}>
          {t('llm.先分幕（两阶段规划）')}
        </Button>
        <Button
          size="small"
          disabled={props.busy || (acts.length === 0 && (guided.acts ?? []).length === 0)}
          onClick={props.onClearActs}
        >
          {t('llm.清除幕')}
        </Button>
      </Row>
      {(acts.length ? acts : guided.acts ?? []).map((act, index) => (
        <Proposal key={`${act.title}-${index}`}>
          {t('llm.第 {{p0}} 幕 {{p1}}：{{p2}}', {
            p0: index + 1,
            p1: act.title,
            p2: act.intent,
          })}
        </Proposal>
      ))}
      <Row>
        <Button loading={props.busy} disabled={props.busy} onClick={props.onPlanChapters}>
          {t('llm.重新生成章节规划')}
        </Button>
        <Button
          type="primary"
          loading={props.busy}
          disabled={props.busy || !props.chapters || props.chapters.length === 0}
          onClick={props.onAdopt}
        >
          {t('llm.采用章节规划')}
        </Button>
      </Row>
      {props.chapters?.map((chapter, index) => (
        <Proposal key={`${chapter.title}-${index}`}>
          {t('llm.{{p0}}：{{p1}}', { p0: chapter.title, p1: chapter.summary })}
        </Proposal>
      ))}
      <Hint>{t('llm.采用后会替换现有大纲章节（场景为空），然后进入场景规划。')}</Hint>
    </>
  );
}
