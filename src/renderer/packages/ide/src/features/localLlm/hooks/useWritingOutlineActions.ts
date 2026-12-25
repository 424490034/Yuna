/**
 * Writing 大纲的本地编辑操作：增删、排序与字段更新（只改内存副本）。
 */
import { useCallback } from 'react';
import type { Dispatch, SetStateAction } from 'react';
import type { WritingOutline, WritingSceneStatus } from '../../../../../../../shared/localLlm/writing';
import { useLocalLlmT } from '../i18n/useLocalLlmT';

// 场景字段补丁
export interface ScenePatch {
  title?: string;
  beats?: string;
  summary?: string;
  status?: WritingSceneStatus;
  targetWords?: number | null;
  pov?: string | null;
  present?: string[];
  sticky?: string[];
}

// 依赖
export interface OutlineActionsDeps {
  outline: WritingOutline | null;
  setOutline: Dispatch<SetStateAction<WritingOutline | null>>;
  selectedSceneId: string | null;
  selectScene: (sceneId: string | null) => void;
  current: { chapterId: string; sceneId: string } | null;
}

// 生成一个安全 ID（浏览器环境）
function newId(): string {
  return globalThis.crypto.randomUUID();
}

// 大纲操作集合
export function useWritingOutlineActions(deps: OutlineActionsDeps) {
  const { outline, setOutline, selectedSceneId, selectScene, current } = deps;
  // 翻译函数
  const t = useLocalLlmT();

  // 更新当前场景
  const patchScene = useCallback(
    (patch: ScenePatch) => {
      if (!outline || !current) return;
      setOutline({
        ...outline,
        chapters: outline.chapters.map((chapter) =>
          chapter.id === current.chapterId
            ? {
                ...chapter,
                scenes: chapter.scenes.map((scene) =>
                  scene.id === current.sceneId ? { ...scene, ...patch } : scene,
                ),
              }
            : chapter,
        ),
      });
    },
    [current, outline, setOutline],
  );

  // 更新当前章节
  const patchChapter = useCallback(
    (patch: Partial<{ title: string; act: string; summary: string }>) => {
      if (!outline || !current) return;
      setOutline({
        ...outline,
        chapters: outline.chapters.map((chapter) =>
          chapter.id === current.chapterId ? { ...chapter, ...patch } : chapter,
        ),
      });
    },
    [current, outline, setOutline],
  );

  // 添加场景
  const addScene = useCallback(
    (chapterId: string) => {
      if (!outline) return;
      const sceneId = newId();
      setOutline({
        ...outline,
        chapters: outline.chapters.map((chapter) =>
          chapter.id === chapterId
            ? {
                ...chapter,
                scenes: [
                  ...chapter.scenes,
                  {
                    id: sceneId,
                    title: t('llm.场景 {{p0}}', { p0: chapter.scenes.length + 1 }),
                    beats: '',
                    summary: '',
                    status: 'idea',
                    targetWords: null,
                  },
                ],
              }
            : chapter,
        ),
      });
      selectScene(sceneId);
    },
    [outline, selectScene, setOutline, t],
  );

  // 添加章节（带一个默认场景）
  const addChapter = useCallback(() => {
    if (!outline) return;
    const chapterId = newId();
    const sceneId = newId();
    setOutline({
      ...outline,
      chapters: [
        ...outline.chapters,
        {
          id: chapterId,
          title: t('llm.第 {{p0}} 章', { p0: outline.chapters.length + 1 }),
          act: '',
          summary: '',
          scenes: [
            {
              id: sceneId,
              title: t('llm.场景 {{p0}}', { p0: 1 }),
              beats: '',
              summary: '',
              status: 'idea',
              targetWords: null,
            },
          ],
        },
      ],
    });
    selectScene(sceneId);
  }, [outline, selectScene, setOutline, t]);

  // 删除场景
  const deleteScene = useCallback(
    (chapterId: string, sceneId: string) => {
      if (!outline) return;
      const chapter = outline.chapters.find((item) => item.id === chapterId);
      if (!chapter) return;
      const remaining = chapter.scenes.filter((scene) => scene.id !== sceneId);
      setOutline({
        ...outline,
        chapters: outline.chapters.map((item) =>
          item.id === chapterId ? { ...item, scenes: remaining } : item,
        ),
      });
      if (selectedSceneId === sceneId) selectScene(remaining[0]?.id ?? null);
    },
    [outline, selectScene, selectedSceneId, setOutline],
  );

  // 删除章节
  const deleteChapter = useCallback(
    (chapterId: string) => {
      if (!outline) return;
      const chapters = outline.chapters.filter((item) => item.id !== chapterId);
      const removed = outline.chapters.find((item) => item.id === chapterId);
      setOutline({ ...outline, chapters });
      if (removed?.scenes.some((scene) => scene.id === selectedSceneId)) {
        selectScene(chapters[0]?.scenes[0]?.id ?? null);
      }
    },
    [outline, selectScene, selectedSceneId, setOutline],
  );

  // 上移 / 下移章节
  const moveChapter = useCallback(
    (chapterId: string, delta: -1 | 1) => {
      if (!outline) return;
      const index = outline.chapters.findIndex((item) => item.id === chapterId);
      const target = index + delta;
      if (index < 0 || target < 0 || target >= outline.chapters.length) return;
      const chapters = [...outline.chapters];
      const [item] = chapters.splice(index, 1);
      chapters.splice(target, 0, item);
      setOutline({ ...outline, chapters });
    },
    [outline, setOutline],
  );

  // 上移 / 下移场景（跨章节时移到相邻章节的末尾 / 开头）
  const moveScene = useCallback(
    (chapterId: string, sceneId: string, delta: -1 | 1) => {
      if (!outline) return;
      const ci = outline.chapters.findIndex((item) => item.id === chapterId);
      if (ci < 0) return;
      const chapter = outline.chapters[ci];
      const si = chapter.scenes.findIndex((scene) => scene.id === sceneId);
      if (si < 0) return;
      const chapters = outline.chapters.map((item) => ({ ...item, scenes: [...item.scenes] }));
      const [scene] = chapters[ci].scenes.splice(si, 1);
      if (delta === -1) {
        if (si > 0) {
          chapters[ci].scenes.splice(si - 1, 0, scene);
        } else if (ci > 0) {
          chapters[ci - 1].scenes.push(scene);
        } else {
          chapters[ci].scenes.splice(si, 0, scene);
          return;
        }
      } else if (si < chapter.scenes.length - 1) {
        chapters[ci].scenes.splice(si + 1, 0, scene);
      } else if (ci < chapters.length - 1) {
        chapters[ci + 1].scenes.unshift(scene);
      } else {
        chapters[ci].scenes.splice(si, 0, scene);
        return;
      }
      setOutline({ ...outline, chapters });
    },
    [outline, setOutline],
  );

  return { patchScene, patchChapter, addScene, addChapter, deleteScene, deleteChapter, moveChapter, moveScene };
}
