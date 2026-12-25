/**
 * 写作向导第三 / 四 / 五步：场景规划、写作入口与完成。
 */
import type { ReactElement } from 'react';
import { Button, Select } from 'antd';
import type {
  WritingGuidedState,
  WritingOutline,
  WritingSceneProposal,
} from '../../../../../../../../shared/localLlm/writing';
import { Hint, Proposal, Row, SelectWidth } from './writingGuidedDialogStyled';
import { useLocalLlmT } from '../../i18n/useLocalLlmT';

// 场景步属性
interface GuidedScenesStepProps {
  guided: WritingGuidedState;
  outline: WritingOutline;
  scenes: WritingSceneProposal[] | null;
  busy: boolean;
  onSelectChapter: (chapterId: string) => void;
  onPlan: () => void;
  onAdopt: () => void;
}

// 场景规划步
export function GuidedScenesStep(props: GuidedScenesStepProps): ReactElement {
  // 翻译函数
  const t = useLocalLlmT();
  return (
    <>
      <Row>
        <SelectWidth>
          <Select
            value={props.guided.planningChapterId ?? undefined}
            options={props.outline.chapters.map((chapter) => ({
              value: chapter.id,
              label: chapter.title,
            }))}
            onChange={props.onSelectChapter}
          />
        </SelectWidth>
        <Button loading={props.busy} disabled={props.busy} onClick={props.onPlan}>
          {t('llm.生成场景规划')}
        </Button>
        <Button
          type="primary"
          loading={props.busy}
          disabled={props.busy || !props.scenes || props.scenes.length === 0}
          onClick={props.onAdopt}
        >
          {t('llm.采用场景规划')}
        </Button>
      </Row>
      {props.scenes?.map((scene, index) => (
        <Proposal key={`${scene.title}-${index}`}>
          {t('llm.{{p0}}：{{p1}}', { p0: scene.title, p1: scene.beats })}
        </Proposal>
      ))}
      <Hint>{t('llm.采用后会替换该章节的场景列表，然后进入写作步骤。')}</Hint>
    </>
  );
}

// 写作步属性
interface GuidedWriteStepProps {
  writingSceneId: string | null;
  busy: boolean;
  onStart: () => void;
  onFinish: () => void;
}

// 写作入口步
export function GuidedWriteStep(props: GuidedWriteStepProps): ReactElement {
  // 翻译函数
  const t = useLocalLlmT();
  return (
    <>
      <Hint>{t('llm.章节与场景规划已完成。在编辑器中写场景（起草 / 续写 / 检查 / 历史 / 设定集 / 状态）。')}</Hint>
      <Row>
        <Button type="primary" onClick={props.onStart}>
          {t('llm.开始写作')}
        </Button>
        <Button loading={props.busy} disabled={props.busy} onClick={props.onFinish}>
          {t('llm.完成向导')}
        </Button>
      </Row>
    </>
  );
}

// 完成步属性
interface GuidedDoneStepProps {
  busy: boolean;
  onRestart: () => void;
}

// 完成步
export function GuidedDoneStep(props: GuidedDoneStepProps): ReactElement {
  // 翻译函数
  const t = useLocalLlmT();
  return (
    <>
      <Hint>{t('llm.向导已完成。可以继续在编辑器中写作。')}</Hint>
      <Row>
        <Button loading={props.busy} disabled={props.busy} onClick={props.onRestart}>
          {t('llm.重新开始向导')}
        </Button>
      </Row>
    </>
  );
}
