/**
 * Writing 编辑器的视图状态：本地副本、保存、检查、结果应用与派生统计。
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { WritingCheckResult, WritingOutline, WritingSceneStatus } from '../../../../../../../shared/localLlm/writing';
import { writingUserMessage } from '../../../../../../../shared/localLlm/writingPrompts';
import { matchEntries } from '../../../../../../../shared/localLlm/writingTriggers';
import { checkTextHash } from '../../../../../../../shared/localLlm/writingChecks';
import { localLlmApi } from '../apis/localLlmApi';
import type { WritingWorkspaceController } from './useWritingWorkspace';
import { useModelOptions } from './useModelOptions';
import { useWritingOutlineActions } from './useWritingOutlineActions';
import type { ScenePatch } from './useWritingOutlineActions';
import { useLocalLlmT } from '../i18n/useLocalLlmT';

// 编辑器状态依赖
export interface WritingEditorDeps {
  // 工作区控制器
  state: WritingWorkspaceController;
  // 设置提示文本
  setMessage: (message: string | null) => void;
}

// 场景状态选项
export const WRITING_STATUS_OPTIONS: { value: WritingSceneStatus; labelKey: string }[] = [
  { value: 'idea', labelKey: 'llm.构思' },
  { value: 'beats', labelKey: 'llm.节拍' },
  { value: 'draft', labelKey: 'llm.草稿' },
  { value: 'revised', labelKey: 'llm.修订' },
];

// 编辑器视图状态
export function useWritingEditor(deps: WritingEditorDeps) {
  const { state, setMessage } = deps;
  // 翻译函数
  const t = useLocalLlmT();
  // 项目状态
  const projectState = state.state;
  // 本地大纲副本
  const [outline, setOutline] = useState<WritingOutline | null>(null);
  // 本地正文副本
  const [text, setText] = useState('');
  // 项目标题
  const [title, setTitle] = useState('');
  // 模型选项
  const models = useModelOptions();
  // 保存中
  const [saving, setSaving] = useState(false);
  // 应用概要中
  const [applying, setApplying] = useState(false);
  // 停止生成请求中
  const [aborting, setAborting] = useState(false);
  // 应用任务正文中
  const [applyingText, setApplyingText] = useState(false);
  // 检查结果（按场景）
  const [checks, setChecks] = useState<Record<string, WritingCheckResult>>({});
  // 检查中
  const [checking, setChecking] = useState(false);

  // 最新项目状态引用（effect 只在切换项目/场景时读取一次，避免保存回流覆盖未保存输入）
  const projectStateRef = useRef(projectState);
  projectStateRef.current = projectState;
  const currentProjectId = projectState?.project.id ?? null;
  // 上次已载入正文的场景键（项目+场景 ID）
  const loadedSceneKeyRef = useRef<string | null>(null);

  // 切换项目时重置本地大纲与标题（同项目内保存回流不覆盖正在编辑的草稿）
  useEffect(() => {
    const ps = projectStateRef.current;
    loadedSceneKeyRef.current = null;
    if (!ps) {
      setOutline(null);
      setTitle('');
      setText('');
      return;
    }
    setOutline(ps.outline);
    setTitle(ps.project.title);
  }, [currentProjectId]);

  // 选中场景变化时载入正文（仅按场景键切换载入，保存正文不重置正在输入的文本）
  useEffect(() => {
    const ps = projectStateRef.current;
    const sceneId = state.selectedSceneId;
    const key = ps && sceneId ? `${ps.project.id}:${sceneId}` : null;
    if (loadedSceneKeyRef.current === key) return;
    loadedSceneKeyRef.current = key;
    if (!ps || !sceneId) {
      setText('');
      return;
    }
    setText(ps.texts[sceneId] ?? '');
  }, [currentProjectId, state.selectedSceneId]);

  // 读取已保存的检查结果（按项目 ID 读取一次，保存正文不重复触发）
  useEffect(() => {
    if (!currentProjectId) return;
    void localLlmApi
      .writingChecks(currentProjectId)
      .then(setChecks)
      .catch(() => undefined);
  }, [currentProjectId]);

  // 当前场景及其章节
  const current = useMemo(() => {
    if (!outline) return null;
    for (const chapter of outline.chapters) {
      const scene = chapter.scenes.find((item) => item.id === state.selectedSceneId);
      if (scene) return { chapter, scene };
    }
    return null;
  }, [outline, state.selectedSceneId]);

  const outlineRef = current
    ? { chapterId: current.chapter.id, sceneId: current.scene.id }
    : null;
  const actions = useWritingOutlineActions({
    outline,
    setOutline,
    selectedSceneId: state.selectedSceneId,
    selectScene: state.selectScene,
    current: outlineRef,
  });

  // 保存大纲
  const saveOutline = useCallback(async () => {
    if (!outline) return;
    setSaving(true);
    setMessage(null);
    const ok = await state.saveOutline(outline);
    setSaving(false);
    setMessage(ok ? t('llm.大纲已保存') : t('llm.大纲未保存成功'));
  }, [outline, setMessage, state, t]);

  // 保存正文
  const saveText = useCallback(async () => {
    if (!state.selectedSceneId) return;
    setSaving(true);
    setMessage(null);
    const ok = await state.saveScene(state.selectedSceneId, text);
    setSaving(false);
    setMessage(ok ? t('llm.正文已保存') : t('llm.正文未保存成功，请查看错误提示'));
  }, [setMessage, state, t, text]);

  // 检查当前场景
  const runCheck = useCallback(async () => {
    if (!projectState || !state.selectedSceneId || checking) return;
    setChecking(true);
    try {
      const result = await localLlmApi.writingCheck(
        projectState.project.id,
        state.selectedSceneId,
      );
      setChecks((previous) => ({ ...previous, [result.sceneId]: result }));
    } catch {
      setMessage(t('llm.检查失败'));
    } finally {
      setChecking(false);
    }
  }, [checking, projectState, setMessage, state.selectedSceneId, t]);

  // 把总结结果写入场景或章节概要
  const applySummary = useCallback(async () => {
    const finished = state.job;
    if (!finished || !finished.text || !outline || !current) return;
    if (applying) return;
    setApplying(true);
    let next = outline;
    if (finished.kind === 'summarizeScene') {
      next = {
        ...outline,
        chapters: outline.chapters.map((chapter) =>
          chapter.id === current.chapter.id
            ? {
                ...chapter,
                scenes: chapter.scenes.map((scene) =>
                  scene.id === current.scene.id ? { ...scene, summary: finished.text } : scene,
                ),
              }
            : chapter,
        ),
      };
    } else if (finished.kind === 'summarizeChapter') {
      next = {
        ...outline,
        chapters: outline.chapters.map((chapter) =>
          chapter.id === current.chapter.id ? { ...chapter, summary: finished.text } : chapter,
        ),
      };
    } else {
      setApplying(false);
      return;
    }
    setOutline(next);
    const ok = await state.saveOutline(next);
    if (ok) state.clearJob();
    else setMessage(t('llm.概要未保存成功，结果已为您保留'));
    setApplying(false);
  }, [applying, current, outline, setMessage, state, t]);

  // 应用任务结果（追加 / 替换），带进行中保护
  const applyResult = useCallback(
    async (mode: 'append' | 'replace') => {
      if (applyingText) return;
      setApplyingText(true);
      try {
        await state.applyJobResult(mode);
      } finally {
        setApplyingText(false);
      }
    },
    [applyingText, state],
  );

  // 停止当前生成（防重复点击）
  const abortJob = useCallback(async () => {
    if (aborting) return;
    setAborting(true);
    try {
      await state.abort();
    } finally {
      setAborting(false);
    }
  }, [aborting, state]);

  // 忽略一条检查发现
  const dismissFinding = useCallback(
    async (index: number) => {
      if (!projectState || !state.selectedSceneId) return;
      try {
        const next = await localLlmApi.writingCheckDismiss(
          projectState.project.id,
          state.selectedSceneId,
          index,
        );
        if (next) setChecks((previous) => ({ ...previous, [next.sceneId]: next }));
      } catch {
        setMessage(t('llm.忽略失败'));
      }
    },
    [projectState, setMessage, state.selectedSceneId, t],
  );

  // 保存项目标题
  const saveTitle = useCallback(() => {
    if (projectState && title.trim() && title !== projectState.project.title) {
      void state.updateProject({ title: title.trim() });
    }
  }, [projectState, state, title]);

  // 字数统计（当前场景用编辑器里的文本）
  const stats = useMemo(() => {
    if (!outline) return { scene: 0, chapter: 0, book: 0 };
    const textOf = (sceneId: string): string =>
      sceneId === state.selectedSceneId ? text : (projectState?.texts[sceneId] ?? '');
    const count = (value: string): number => value.replace(/\s+/g, '').length;
    const currentChapter = outline.chapters.find((chapter) =>
      chapter.scenes.some((scene) => scene.id === state.selectedSceneId),
    );
    return {
      scene: count(text),
      chapter: currentChapter
        ? currentChapter.scenes.reduce((sum, scene) => sum + count(textOf(scene.id)), 0)
        : 0,
      book: outline.chapters.reduce(
        (sum, chapter) =>
          sum + chapter.scenes.reduce((total, scene) => total + count(textOf(scene.id)), 0),
        0,
      ),
    };
  }, [outline, projectState, state.selectedSceneId, text]);

  // 发给模型的用户消息预览
  const promptPreview = useMemo(() => {
    if (!projectState || !state.selectedSceneId) return '';
    return writingUserMessage(projectState, state.selectedSceneId, 'continue');
  }, [projectState, state.selectedSceneId]);

  // 本次命中的设定条目
  const triggered = useMemo(() => {
    if (!projectState || !current) return [];
    const scene = current.scene;
    const scan = `${scene.beats}\n${scene.summary}\n${text.slice(-3000)}`;
    return matchEntries(projectState.bible ?? [], scan, scene).map((candidate) => ({
      name: candidate.entry.name,
      reason: candidate.reason,
    }));
  }, [current, projectState, text]);

  // 当前正文指纹（用于判断检查结果是否过期）
  const textHash = useMemo(() => checkTextHash(text), [text]);

  // 任务运行中
  const running =
    state.starting || (state.job !== null && ['queued', 'preparing', 'writing'].includes(state.job.status));
  // 当前场景检查结果
  const checkResult = state.selectedSceneId ? (checks[state.selectedSceneId] ?? null) : null;
  // 场景状态文案
  const statusKey = current
    ? (WRITING_STATUS_OPTIONS.find((item) => item.value === current.scene.status)?.labelKey ?? '')
    : '';
  const statusLabel = statusKey ? t(statusKey) : '';

  return {
    projectState,
    outline,
    setOutline,
    text,
    setText,
    title,
    setTitle,
    models,
    saving,
    applying,
    aborting,
    applyingText,
    checking,
    current,
    running,
    checkResult,
    statusLabel,
    stats,
    promptPreview,
    triggered,
    textHash,
    saveOutline,
    saveText,
    runCheck,
    applySummary,
    applyResult,
    abortJob,
    dismissFinding,
    saveTitle,
    patchScene: (patch: ScenePatch) => actions.patchScene(patch),
    patchChapter: (patch: Partial<{ title: string; act: string; summary: string }>) =>
      actions.patchChapter(patch),
    addScene: actions.addScene,
    addChapter: actions.addChapter,
    deleteScene: actions.deleteScene,
    deleteChapter: actions.deleteChapter,
    moveChapter: actions.moveChapter,
    moveScene: actions.moveScene,
  };
}
