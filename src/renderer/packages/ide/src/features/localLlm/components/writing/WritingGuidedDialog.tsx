/**
 * Writing guided 向导：故事设定 → 生成并采用章节规划 → 生成并采用场景规划 → 进入写作。
 */
import type { ReactElement } from 'react';
import { Modal } from 'antd';
import type {
  WritingGuidedState,
  WritingOutline,
  WritingProjectState,
} from '../../../../../../../../shared/localLlm/writing';
import { getYunaRootPopupContainer } from '../../../../../../agent-chat/src/utils/yunaPopupContainer';
import { useGuidedFlow } from '../../hooks/useGuidedFlow';
import { GuidedSettingsStep } from './GuidedSettingsStep';
import { GuidedChaptersStep } from './GuidedChaptersStep';
import { GuidedScenesStep, GuidedWriteStep, GuidedDoneStep } from './GuidedPlanSteps';
import { Steps, StepActive, Hint } from './writingGuidedDialogStyled';
import { useLocalLlmT } from '../../i18n/useLocalLlmT';

// 步骤标签 key
const STEP_LABEL_KEYS: Record<WritingGuidedState['step'], string> = {
  settings: 'llm.故事设定',
  chapters: 'llm.章节',
  scenes: 'llm.场景',
  write: 'llm.写作',
  done: 'llm.完成',
};

// guided 窗口属性
interface WritingGuidedDialogProps {
  open: boolean;
  onClose: () => void;
  projectId: string;
  state: WritingProjectState;
  saveOutline: (outline: WritingOutline) => Promise<boolean>;
  selectScene: (sceneId: string) => void;
  refreshProject: () => Promise<void>;
}

// Writing guided 向导窗口
export function WritingGuidedDialog(props: WritingGuidedDialogProps): ReactElement {
  // 翻译函数
  const t = useLocalLlmT();
  // 向导流程状态与动作
  const {
    guided,
    chapters,
    acts,
    scenes,
    clearScenes,
    busy,
    message,
    modelChoices,
    patchSettings,
    saveGuided,
    planChapters,
    planActs,
    clearActs,
    adoptChapters,
    planScenes,
    adoptScenes,
  } = useGuidedFlow({
    open: props.open,
    projectId: props.projectId,
    state: props.state,
    saveOutline: props.saveOutline,
    selectScene: props.selectScene,
  });

  // 当前步骤下标
  const order: WritingGuidedState['step'][] = ['settings', 'chapters', 'scenes', 'write', 'done'];
  const stepIndex = order.indexOf(guided.step);
  return (
    <Modal
      rootClassName="local-llm-modal"
      open={props.open}
      title={t('llm.写作向导')}
      footer={null}
      width={760}
      destroyOnHidden
      onCancel={props.onClose}
      getContainer={getYunaRootPopupContainer}
    >
      <Steps>
        {order.map((step, index) => (
          <span key={step}>
            {index === stepIndex ? (
              <StepActive>{t(STEP_LABEL_KEYS[step])}</StepActive>
            ) : (
              t(STEP_LABEL_KEYS[step])
            )}
          </span>
        ))}
      </Steps>
      {guided.step === 'settings' ? (
        <GuidedSettingsStep
          guided={guided}
          modelChoices={modelChoices}
          busy={busy}
          onPatch={patchSettings}
          onSubmit={() => void planChapters()}
        />
      ) : null}
      {guided.step === 'chapters' ? (
        <GuidedChaptersStep
          guided={guided}
          acts={acts}
          chapters={chapters}
          busy={busy}
          onPlanActs={() => void planActs()}
          onClearActs={() => void clearActs()}
          onPlanChapters={() => void planChapters()}
          onAdopt={() => void adoptChapters()}
        />
      ) : null}
      {guided.step === 'scenes' ? (
        <GuidedScenesStep
          guided={guided}
          outline={props.state.outline}
          scenes={scenes}
          busy={busy}
          onSelectChapter={(value) => {
            void saveGuided({ ...guided, planningChapterId: value });
            clearScenes();
          }}
          onPlan={() => void planScenes()}
          onAdopt={() => void adoptScenes()}
        />
      ) : null}
      {guided.step === 'write' ? (
        <GuidedWriteStep
          writingSceneId={guided.writingSceneId}
          busy={busy}
          onStart={() => {
            if (guided.writingSceneId) props.selectScene(guided.writingSceneId);
            props.onClose();
          }}
          onFinish={() => void saveGuided({ ...guided, step: 'done' })}
        />
      ) : null}
      {guided.step === 'done' ? (
        <GuidedDoneStep busy={busy} onRestart={() => void saveGuided({ ...guided, step: 'settings' })} />
      ) : null}
      {message ? <Hint>{message}</Hint> : null}
    </Modal>
  );
}
