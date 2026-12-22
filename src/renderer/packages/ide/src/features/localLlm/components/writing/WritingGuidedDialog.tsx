/**
 * Writing guided 向导：故事设定 → 生成并采用章节规划 → 生成并采用场景规划 → 进入写作。
 */
import { useCallback, useEffect, useState } from 'react';
import type { ReactElement } from 'react';
import { Button, Input, InputNumber, Modal, Select, Switch } from 'antd';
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
import {
  canonRulesFromText,
  canonRulesText,
  GUIDED_QUESTIONS_PER_ROUND,
} from '../../../../../../../../shared/localLlm/writingGuided';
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
  // 幕提案
  const [acts, setActs] = useState<{ title: string; intent: string }[]>([]);
  // 场景提案
  const [scenes, setScenes] = useState<WritingSceneProposal[] | null>(null);
  // 忙碌
  const [busy, setBusy] = useState(false);
  // 提示
  const [message, setMessage] = useState<string | null>(null);
  // 可选规划模型（本地 + OpenRouter）
  const [modelChoices, setModelChoices] = useState<{ id: string; name: string }[]>([]);

  // 打开时读取模型列表
  useEffect(() => {
    if (!props.open) return;
    void Promise.all([
      localLlmApi.adventureModels().catch(() => []),
      localLlmApi
        .cloudState()
        .then((state) =>
          state.models.map((model) => ({
            id: `openrouter/${model.slug}`,
            name: `${model.info.name || model.slug}（OpenRouter）`,
          })),
        )
        .catch(() => []),
      localLlmApi
        .remoteTunnelList()
        .then((list) =>
          list
            .filter((tunnel) => tunnel.status === 'ready')
            .map((tunnel) => ({
              id: `vast/${tunnel.name}`,
              name: `${tunnel.name}（租用实例）`,
            })),
        )
        .catch(() => []),
    ]).then(([local, cloud, remote]) =>
      setModelChoices([
        ...local.map((model) => ({ id: model.id, name: model.name })),
        ...cloud,
        ...remote,
      ]),
    );
  }, [props.open]);

  // 打开时复制向导状态
  useEffect(() => {
    if (props.open) {
      setGuided(props.state.guided);
      setChapters(null);
      setActs(props.state.guided.acts ?? []);
      setScenes(null);
      setMessage(null);
    }
  }, [props.open, props.state.guided]);

  // 保存向导状态
  const saveGuided = useCallback(
    async (next: WritingGuidedState) => {
      if (busy) return guided;
      setBusy(true);
      try {
        const saved = await localLlmApi.writingGuidedSave(props.projectId, next);
        setGuided(saved);
        return saved;
      } catch {
        setMessage('无法保存向导状态');
        return guided;
      } finally {
        setBusy(false);
      }
    },
    [busy, guided, props.projectId],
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

  // 先生成幕规划并保存
  const planActs = useCallback(async () => {
    if (busy) return;
    setBusy(true);
    setMessage(null);
    try {
      const proposals = await localLlmApi.writingGuidedPlanActs(props.projectId);
      setActs(proposals);
      setChapters(null);
      const saved = await saveGuided({ ...guided, acts: proposals });
      setGuided(saved);
      if (proposals.length === 0) setMessage('模型没有给出幕规划');
    } catch {
      setMessage('无法生成幕规划');
    } finally {
      setBusy(false);
    }
  }, [busy, guided, props.projectId, saveGuided]);

  // 清除幕规划
  const clearActs = useCallback(async () => {
    if (busy) return;
    setBusy(true);
    try {
      setActs([]);
      const saved = await saveGuided({ ...guided, acts: [] });
      setGuided(saved);
    } finally {
      setBusy(false);
    }
  }, [busy, guided, saveGuided]);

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
            <Field>
              <span>长度</span>
              <SelectWidth>
                <Select
                  value={guided.settings.length ?? 'novel'}
                  options={[
                    { value: 'short', label: '短篇' },
                    { value: 'novella', label: '中篇' },
                    { value: 'novel', label: '长篇' },
                  ]}
                  onChange={(value: 'short' | 'novella' | 'novel') => patchSettings({ length: value })}
                />
              </SelectWidth>
            </Field>
            <Field>
              <span>规划方式</span>
              <SelectWidth>
                <Select
                  value={guided.settings.planning ?? 'chapters'}
                  options={[
                    { value: 'chapters', label: '先章节，再逐章场景' },
                    { value: 'full', label: '一次规划全部' },
                  ]}
                  onChange={(value: 'chapters' | 'full') => patchSettings({ planning: value })}
                />
              </SelectWidth>
            </Field>
          </Row>
          <Field>
            <span>规划模型（章节 / 场景 / 辅助用；留空 = 项目模型）</span>
            <SelectWidth>
              <Select
                allowClear
                value={guided.settings.planModelId ?? undefined}
                placeholder="使用项目模型"
                options={modelChoices.map((model) => ({ value: model.id, label: model.name }))}
                onChange={(value?: string) => patchSettings({ planModelId: value ?? null })}
              />
            </SelectWidth>
          </Field>
          <Row>
            <Field>
              <span>章节数（留空 = 长度默认）</span>
              <InputNumber
                min={1}
                max={100}
                value={guided.settings.chapters ?? undefined}
                onChange={(value) =>
                  patchSettings({ chapters: typeof value === 'number' ? value : null })
                }
              />
            </Field>
            <Field>
              <span>每章场景数（1–12）</span>
              <InputNumber
                min={1}
                max={12}
                value={guided.settings.scenesPerChapter ?? undefined}
                onChange={(value) =>
                  patchSettings({ scenesPerChapter: typeof value === 'number' ? value : null })
                }
              />
            </Field>
            <Field>
              <span>每场景字数（300–10000）</span>
              <InputNumber
                min={300}
                max={10000}
                step={100}
                value={guided.settings.wordsPerScene ?? undefined}
                onChange={(value) =>
                  patchSettings({ wordsPerScene: typeof value === 'number' ? value : null })
                }
              />
            </Field>
          </Row>
          <Field>
            <span>既定设定规则（每行一条，最多 50 条）</span>
            <Input.TextArea
              rows={3}
              value={canonRulesText(guided.settings.canonRules ?? [])}
              onChange={(event) => patchSettings({ canonRules: canonRulesFromText(event.target.value) })}
            />
          </Field>
          <Row>
            <Field>
              <span>书名作者（可空）</span>
              <Input
                value={guided.settings.bookAuthor ?? ''}
                onChange={(event) => patchSettings({ bookAuthor: event.target.value || null })}
              />
            </Field>
            <Field>
              <span>语言标签</span>
              <Input
                value={guided.settings.bookLanguage ?? ''}
                placeholder="en / zh / pt-BR"
                onChange={(event) => patchSettings({ bookLanguage: event.target.value || null })}
              />
            </Field>
            <Field>
              <span>每轮提问数（{GUIDED_QUESTIONS_PER_ROUND.min}–{GUIDED_QUESTIONS_PER_ROUND.max}）</span>
              <InputNumber
                min={GUIDED_QUESTIONS_PER_ROUND.min}
                max={GUIDED_QUESTIONS_PER_ROUND.max}
                value={guided.settings.questionsPerRound ?? undefined}
                onChange={(value) =>
                  patchSettings({ questionsPerRound: typeof value === 'number' ? value : null })
                }
              />
            </Field>
          </Row>
          <Row>
            <span>跳过场景提问直接写作</span>
            <Switch
              checked={guided.settings.skipQuestions === true}
              onChange={(checked) => patchSettings({ skipQuestions: checked })}
            />
          </Row>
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
            <Button size="small" loading={busy} disabled={busy} onClick={() => void planActs()}>
              先分幕（两阶段规划）
            </Button>
            <Button size="small" disabled={busy || (acts.length === 0 && (guided.acts ?? []).length === 0)} onClick={() => void clearActs()}>
              清除幕
            </Button>
          </Row>
          {(acts.length ? acts : guided.acts ?? []).map((act, index) => (
            <Proposal key={`${act.title}-${index}`}>
              {`第 ${index + 1} 幕 ${act.title}：${act.intent}`}
            </Proposal>
          ))}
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
          <Button
            loading={busy}
            disabled={busy}
            onClick={() => void saveGuided({ ...guided, step: 'done' })}
          >
            完成向导
          </Button>
          </Row>
        </>
      ) : null}
      {guided.step === 'done' ? (
        <>
          <Hint>向导已完成。可以继续在编辑器中写作。</Hint>
          <Row>
            <Button loading={busy} disabled={busy} onClick={() => void saveGuided({ ...guided, step: 'settings' })}>
              重新开始向导
            </Button>
          </Row>
        </>
      ) : null}
      {message ? <Hint>{message}</Hint> : null}
    </Modal>
  );
}
