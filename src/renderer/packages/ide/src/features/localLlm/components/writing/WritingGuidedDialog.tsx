/**
 * Writing guided 向导：故事设定 → 生成并采用章节规划 → 生成并采用场景规划 → 进入写作。
 */
import { useCallback, useEffect, useState } from 'react';
import type { ReactElement } from 'react';
import { Button, Input, Modal, Select } from 'antd';
import styled from 'styled-components';
import type {
  WritingChapterProposal,
  WritingGuidedSettings,
  WritingGuidedState,
  WritingOutline,
  WritingProjectState,
  WritingSceneProposal,
} from '../../../../../../../../shared/localLlm/writing';
import { localLlmTheme as theme } from '../../theme/localLlmTheme';
import { localLlmApi } from '../../apis/localLlmApi';
import { getYunaRootPopupContainer } from '../../../yuna/utils/yunaPopupContainer';

// 步骤条
const Steps = styled.div`
  display: flex;
  gap: 8px;
  margin-bottom: 10px;
  color: ${theme.textMuted};
  font-size: var(--void-font-size-xs);
`;

// 当前步骤
const StepActive = styled.span`
  color: ${theme.accent};
  font-weight: var(--void-font-weight-semibold);
`;

// 字段
const Field = styled.label`
  display: flex;
  flex-direction: column;
  gap: 4px;
  margin-bottom: 8px;
  color: ${theme.textMuted};
  font-size: var(--void-font-size-xs);
`;

// 行
const Row = styled.div`
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
  margin: 8px 0;
`;

// 提案项
const Proposal = styled.div`
  padding: 6px 10px;
  border: 1px solid ${theme.borderSoft};
  border-radius: var(--void-radius-sm);
  font-size: var(--void-font-size-xs);
  color: ${theme.textPrimary};
  margin-bottom: 4px;
`;

// 提示
const Hint = styled.div`
  color: ${theme.textMuted};
  font-size: var(--void-font-size-xs);
`;

// 固定宽度的选择器容器
const SelectWidth = styled.div`
  width: 240px;
`;

// 步骤标签
const STEP_LABELS: Record<WritingGuidedState['step'], string> = {
  settings: '故事设定',
  chapters: '章节规划',
  scenes: '场景规划',
  write: '写作',
  done: '完成',
};

// guided 窗口属性
interface WritingGuidedDialogProps {
  open: boolean;
  onClose: () => void;
  projectId: string;
  state: WritingProjectState;
  saveOutline: (outline: WritingOutline) => Promise<void>;
  selectScene: (sceneId: string) => void;
  refreshProject: () => Promise<void>;
}

// Writing guided 向导窗口
export function WritingGuidedDialog(props: WritingGuidedDialogProps): ReactElement {
  // 向导状态
  const [guided, setGuided] = useState<WritingGuidedState>(props.state.guided);
  // 章节提案
  const [chapters, setChapters] = useState<WritingChapterProposal[] | null>(null);
  // 场景提案
  const [scenes, setScenes] = useState<WritingSceneProposal[] | null>(null);
  // 忙碌
  const [busy, setBusy] = useState(false);
  // 提示
  const [message, setMessage] = useState<string | null>(null);

  // 打开时复制向导状态
  useEffect(() => {
    if (props.open) {
      setGuided(props.state.guided);
      setChapters(null);
      setScenes(null);
      setMessage(null);
    }
  }, [props.open, props.state.guided]);

  // 保存向导状态
  const saveGuided = useCallback(
    async (next: WritingGuidedState) => {
      try {
        const saved = await localLlmApi.writingGuidedSave(props.projectId, next);
        setGuided(saved);
        return saved;
      } catch {
        setMessage('无法保存向导状态');
        return guided;
      }
    },
    [guided, props.projectId],
  );

  // 更新设定字段
  const patchSettings = useCallback((patch: Partial<WritingGuidedSettings>) => {
    setGuided((previous) => ({
      ...previous,
      settings: { ...previous.settings, ...patch },
    }));
  }, []);

  // 生成章节规划
  const planChapters = useCallback(async () => {
    if (busy) return;
    setBusy(true);
    setMessage(null);
    try {
      const saved = await saveGuided({ ...guided, step: 'chapters' });
      setChapters(await localLlmApi.writingGuidedPlanChapters(props.projectId));
      setGuided(saved);
    } catch {
      setMessage('无法生成章节规划');
    } finally {
      setBusy(false);
    }
  }, [busy, guided, props.projectId, saveGuided]);

  // 采用章节规划
  const adoptChapters = useCallback(async () => {
    if (!chapters || chapters.length === 0 || busy) return;
    setBusy(true);
    try {
      const outline: WritingOutline = {
        format: 1,
        chapters: chapters.map((chapter) => ({
          id: globalThis.crypto.randomUUID(),
          title: chapter.title,
          act: '',
          summary: chapter.summary,
          scenes: [],
        })),
      };
      await props.saveOutline(outline);
      const first = outline.chapters[0]?.id ?? null;
      const saved = await saveGuided({
        ...guided,
        step: 'scenes',
        planningChapterId: first,
      });
      setGuided(saved);
      setChapters(null);
    } finally {
      setBusy(false);
    }
  }, [busy, chapters, guided, props, saveGuided]);

  // 生成场景规划
  const planScenes = useCallback(async () => {
    if (busy || !guided.planningChapterId) return;
    setBusy(true);
    setMessage(null);
    try {
      setScenes(
        await localLlmApi.writingGuidedPlanScenes(props.projectId, guided.planningChapterId),
      );
    } catch {
      setMessage('无法生成场景规划');
    } finally {
      setBusy(false);
    }
  }, [busy, guided.planningChapterId, props.projectId]);

  // 采用场景规划
  const adoptScenes = useCallback(async () => {
    if (!scenes || scenes.length === 0 || busy || !guided.planningChapterId) return;
    setBusy(true);
    try {
      const chapterId = guided.planningChapterId;
      const outline: WritingOutline = {
        ...props.state.outline,
        chapters: props.state.outline.chapters.map((chapter) =>
          chapter.id === chapterId
            ? {
                ...chapter,
                scenes: scenes.map((scene) => ({
                  id: globalThis.crypto.randomUUID(),
                  title: scene.title,
                  beats: scene.beats,
                  summary: '',
                  status: 'idea' as const,
                  targetWords: null,
                })),
              }
            : chapter,
        ),
      };
      await props.saveOutline(outline);
      const chapter = outline.chapters.find((item) => item.id === chapterId);
      const firstScene = chapter?.scenes[0]?.id ?? null;
      await saveGuided({ ...guided, step: 'write', writingSceneId: firstScene });
      setScenes(null);
      if (firstScene) props.selectScene(firstScene);
    } finally {
      setBusy(false);
    }
  }, [busy, guided, props, saveGuided, scenes]);

  // 当前步骤下标
  const order: WritingGuidedState['step'][] = ['settings', 'chapters', 'scenes', 'write', 'done'];
  const stepIndex = order.indexOf(guided.step);

  return (
    <Modal
      open={props.open}
      title="写作向导"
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
              <StepActive>{STEP_LABELS[step]}</StepActive>
            ) : (
              STEP_LABELS[step]
            )}
          </span>
        ))}
      </Steps>
      {guided.step === 'settings' ? (
        <>
          <Field>
            <span>题材</span>
            <Input
              value={guided.settings.genre}
              onChange={(event) => patchSettings({ genre: event.target.value })}
            />
          </Field>
          <Field>
            <span>前提 / 故事讲什么</span>
            <Input.TextArea
              rows={3}
              value={guided.settings.premise}
              onChange={(event) => patchSettings({ premise: event.target.value })}
            />
          </Field>
          <Field>
            <span>基调</span>
            <Input
              value={guided.settings.tone}
              onChange={(event) => patchSettings({ tone: event.target.value })}
            />
          </Field>
          <Field>
            <span>视角与时态</span>
            <Input
              value={guided.settings.pov}
              placeholder="例如：第三人称有限视角，过去时"
              onChange={(event) => patchSettings({ pov: event.target.value })}
            />
          </Field>
          <Field>
            <span>风格说明</span>
            <Input.TextArea
              rows={2}
              value={guided.settings.style}
              onChange={(event) => patchSettings({ style: event.target.value })}
            />
          </Field>
          <Row>
            <Button
              type="primary"
              loading={busy}
              disabled={busy}
              onClick={() => void planChapters()}
            >
              保存设定并生成章节规划
            </Button>
          </Row>
        </>
      ) : null}
      {guided.step === 'chapters' ? (
        <>
          <Row>
            <Button loading={busy} disabled={busy} onClick={() => void planChapters()}>
              重新生成章节规划
            </Button>
            <Button
              type="primary"
              loading={busy}
              disabled={busy || !chapters || chapters.length === 0}
              onClick={() => void adoptChapters()}
            >
              采用章节规划
            </Button>
          </Row>
          {chapters?.map((chapter, index) => (
            <Proposal key={`${chapter.title}-${index}`}>
              {chapter.title}：{chapter.summary}
            </Proposal>
          ))}
          <Hint>采用后会替换现有大纲章节（场景为空），然后进入场景规划。</Hint>
        </>
      ) : null}
      {guided.step === 'scenes' ? (
        <>
          <Row>
            <SelectWidth>
              <Select
                value={guided.planningChapterId ?? undefined}
                options={props.state.outline.chapters.map((chapter) => ({
                  value: chapter.id,
                  label: chapter.title,
                }))}
                onChange={(value: string) => {
                  void saveGuided({ ...guided, planningChapterId: value });
                  setScenes(null);
                }}
              />
            </SelectWidth>
            <Button loading={busy} disabled={busy} onClick={() => void planScenes()}>
              生成场景规划
            </Button>
            <Button
              type="primary"
              loading={busy}
              disabled={busy || !scenes || scenes.length === 0}
              onClick={() => void adoptScenes()}
            >
              采用场景规划
            </Button>
          </Row>
          {scenes?.map((scene, index) => (
            <Proposal key={`${scene.title}-${index}`}>
              {scene.title}：{scene.beats}
            </Proposal>
          ))}
          <Hint>采用后会替换该章节的场景列表，然后进入写作步骤。</Hint>
        </>
      ) : null}
      {guided.step === 'write' ? (
        <>
          <Hint>章节与场景规划已完成。在编辑器中写场景（起草 / 续写 / 检查 / 历史 / 设定集 / 状态）。</Hint>
          <Row>
            <Button
              type="primary"
              onClick={() => {
                if (guided.writingSceneId) props.selectScene(guided.writingSceneId);
                props.onClose();
              }}
            >
              开始写作
            </Button>
            <Button onClick={() => void saveGuided({ ...guided, step: 'done' })}>完成向导</Button>
          </Row>
        </>
      ) : null}
      {guided.step === 'done' ? (
        <>
          <Hint>向导已完成。可以继续在编辑器中写作。</Hint>
          <Row>
            <Button onClick={() => void saveGuided({ ...guided, step: 'settings' })}>
              重新开始向导
            </Button>
          </Row>
        </>
      ) : null}
      {message ? <Hint>{message}</Hint> : null}
    </Modal>
  );
}
