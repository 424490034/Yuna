/**
 * Writing guided 向导流程 hook：状态读写、规划生成与采用。
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import type {
  WritingChapterProposal,
  WritingGuidedSettings,
  WritingGuidedState,
  WritingOutline,
  WritingProjectState,
  WritingSceneProposal,
} from '../../../../../../../shared/localLlm/writing';
import { localLlmApi } from '../apis/localLlmApi';
import { useLocalLlmT } from '../i18n/useLocalLlmT';

// hook 依赖
interface GuidedFlowDeps {
  open: boolean;
  projectId: string;
  state: WritingProjectState;
  saveOutline: (outline: WritingOutline) => Promise<boolean>;
  selectScene: (sceneId: string) => void;
}

// 向导流程状态与动作
export function useGuidedFlow(deps: GuidedFlowDeps) {
  const { open, projectId, state } = deps;
  // 翻译函数
  const t = useLocalLlmT();
  // 向导状态
  const [guided, setGuided] = useState<WritingGuidedState>(state.guided);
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
  // 可选规划模型（本地 + IDE 云端 + 租用隧道）
  const [modelChoices, setModelChoices] = useState<{ id: string; name: string }[]>([]);

  // 打开时读取模型列表
  useEffect(() => {
    if (!open) return;
    void Promise.all([
      localLlmApi.adventureModels({ includeRemote: true }).catch(() => []),
      localLlmApi
        .cloudState()
        .then((cloud) =>
          cloud.providers.flatMap((provider) =>
            provider.models
              .filter((model) => model.selected && model.available)
              .map((model) => ({
                id: model.key,
                name: `${model.displayName}（${provider.name}）`,
              })),
          ),
        )
        .catch(() => []),
      localLlmApi
        .remoteTunnelList()
        .then((list) =>
          list
            .filter((tunnel) => tunnel.status === 'ready')
            .map((tunnel) => ({
              id: `vast/${tunnel.name}`,
              name: t('llm.{{p0}}（租用实例）', { p0: tunnel.name }),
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
  }, [open, t]);

  // 打开瞬间复制一次向导状态；引用变化（活动推送）不得清空在途提案
  const prevOpenRef = useRef(false);
  useEffect(() => {
    if (open && !prevOpenRef.current) {
      setGuided(state.guided);
      setChapters(null);
      setActs(state.guided.acts ?? []);
      setScenes(null);
      setMessage(null);
    }
    prevOpenRef.current = open;
  }, [open, state.guided]);

  // 仅持久化向导状态（不切换 busy，供外层已持有 busy 的长流程内部调用）
  const persistGuided = useCallback(
    async (next: WritingGuidedState): Promise<WritingGuidedState> => {
      const saved = await localLlmApi.writingGuidedSave(projectId, next);
      setGuided(saved);
      return saved;
    },
    [projectId],
  );

  // 保存向导状态（独立触发时自管 busy）
  const saveGuided = useCallback(
    async (next: WritingGuidedState): Promise<WritingGuidedState> => {
      if (busy) return guided;
      setBusy(true);
      try {
        return await persistGuided(next);
      } catch {
        setMessage(t('llm.无法保存向导状态'));
        return guided;
      } finally {
        setBusy(false);
      }
    },
    [busy, guided, persistGuided, t],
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
      const saved = await persistGuided({ ...guided, step: 'chapters' });
      const proposals = await localLlmApi.writingGuidedPlanChapters(projectId);
      setChapters(proposals);
      setGuided({ ...saved, step: 'chapters' });
    } catch {
      setMessage(t('llm.无法生成章节规划'));
    } finally {
      setBusy(false);
    }
  }, [busy, guided, persistGuided, projectId, t]);

  // 先生成幕规划并保存
  const planActs = useCallback(async () => {
    if (busy) return;
    setBusy(true);
    setMessage(null);
    try {
      const proposals = await localLlmApi.writingGuidedPlanActs(projectId);
      setActs(proposals);
      setChapters(null);
      const saved = await persistGuided({ ...guided, acts: proposals });
      setGuided(saved);
      if (proposals.length === 0) setMessage(t('llm.模型没有给出幕规划'));
    } catch {
      setMessage(t('llm.无法生成幕规划'));
    } finally {
      setBusy(false);
    }
  }, [busy, guided, persistGuided, projectId, t]);

  // 清除幕规划
  const clearActs = useCallback(async () => {
    if (busy) return;
    setBusy(true);
    try {
      setActs([]);
      const saved = await persistGuided({ ...guided, acts: [] });
      setGuided(saved);
    } finally {
      setBusy(false);
    }
  }, [busy, guided, persistGuided]);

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
      await deps.saveOutline(outline);
      const first = outline.chapters[0]?.id ?? null;
      const saved = await persistGuided({
        ...guided,
        step: 'scenes',
        planningChapterId: first,
      });
      setGuided(saved);
      setChapters(null);
    } finally {
      setBusy(false);
    }
  }, [busy, chapters, deps, guided, persistGuided]);

  // 生成场景规划
  const planScenes = useCallback(async () => {
    if (busy || !guided.planningChapterId) return;
    setBusy(true);
    setMessage(null);
    try {
      setScenes(
        await localLlmApi.writingGuidedPlanScenes(projectId, guided.planningChapterId),
      );
    } catch {
      setMessage(t('llm.无法生成场景规划'));
    } finally {
      setBusy(false);
    }
  }, [busy, guided.planningChapterId, projectId, t]);

  // 采用场景规划
  const adoptScenes = useCallback(async () => {
    if (!scenes || scenes.length === 0 || busy || !guided.planningChapterId) return;
    setBusy(true);
    try {
      const chapterId = guided.planningChapterId;
      const outline: WritingOutline = {
        ...state.outline,
        chapters: state.outline.chapters.map((chapter) =>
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
      await deps.saveOutline(outline);
      const chapter = outline.chapters.find((item) => item.id === chapterId);
      const firstScene = chapter?.scenes[0]?.id ?? null;
      await persistGuided({ ...guided, step: 'write', writingSceneId: firstScene });
      setScenes(null);
      if (firstScene) deps.selectScene(firstScene);
    } finally {
      setBusy(false);
    }
  }, [busy, deps, guided, persistGuided, scenes, state.outline]);

  // 清空场景提案
  const clearScenes = useCallback(() => setScenes(null), []);

  return {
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
  };
}
