/**
 * Writing 编辑器：项目标题与模型、章节 / 场景大纲、场景正文编辑与本地模型写作。
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import type { ReactElement } from 'react';
import { Button, Input, Popconfirm, Select } from 'antd';
import {
  ArrowDownOutlined,
  ArrowLeftOutlined,
  ArrowUpOutlined,
  BgColorsOutlined,
  BookOutlined,
  CompassOutlined,
  CompressOutlined,
  DatabaseOutlined,
  DeleteOutlined,
  EditOutlined,
  ExpandOutlined,
  FileTextOutlined,
  HistoryOutlined,
  MessageOutlined,
  ThunderboltOutlined,
  PlusOutlined,
  PlayCircleOutlined,
  ReadOutlined,
  SaveOutlined,
  SafetyCertificateOutlined,
  StopOutlined,
} from '@ant-design/icons';
import styled from 'styled-components';
import type { WritingOutline, WritingSceneStatus } from '../../../../../../../../shared/localLlm/writing';
import type { WritingCheckResult } from '../../../../../../../../shared/localLlm/writing';
import { writingUserMessage } from '../../../../../../../../shared/localLlm/writingPrompts';
import { matchEntries } from '../../../../../../../../shared/localLlm/writingTriggers';
import { checkTextHash } from '../../../../../../../../shared/localLlm/writingChecks';
import { localLlmTheme as theme } from '../../theme/localLlmTheme';
import { ModeReloadBar } from '../ModeReloadBar';
import type { WritingWorkspaceController } from '../../hooks/useWritingWorkspace';
import { localLlmApi } from '../../apis/localLlmApi';
import { WritingBibleDialog } from './WritingBibleDialog';
import { WritingStateDialog } from './WritingStateDialog';
import { WritingHistoryDialog } from './WritingHistoryDialog';
import { WritingGuidedDialog } from './WritingGuidedDialog';
import { WritingStyleDialog } from './WritingStyleDialog';
import { WritingInterviewDialog } from './WritingInterviewDialog';
import { WritingSidePanel } from './WritingSidePanel';
import { WritingExportDialog } from './WritingExportDialog';

// 容器
const Wrap = styled.div`
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
`;

// 顶栏
const Header = styled.header`
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 10px 16px;
  border-bottom: 1px solid ${theme.borderSoft};
`;

// 主体
const Body = styled.div`
  flex: 1;
  min-height: 0;
  display: flex;
`;

// 左栏
const Side = styled.aside`
  width: 260px;
  flex-shrink: 0;
  overflow-y: auto;
  border-right: 1px solid ${theme.borderSoft};
  padding: 12px;
  display: flex;
  flex-direction: column;
  gap: 8px;
`;

// 中间编辑区
const Main = styled.div`
  flex: 1;
  min-width: 0;
  min-height: 0;
  display: flex;
  flex-direction: column;
`;

// 顶栏标题输入
const TitleInput = styled(Input)`
  && {
    width: 240px;
    border-color: transparent;
    background: transparent;
    font-weight: var(--void-font-weight-semibold);
  }
`;

// 顶栏占位
const HeaderSpacer = styled.div`
  flex: 1;
`;

// 场景标题栏
const SceneBar = styled.div`
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 14px 24px 8px;
`;

// 场景标题组
const SceneHeading = styled.div`
  display: flex;
  align-items: baseline;
  gap: 8px;
  min-width: 0;
  flex: 1;
`;

// 场景名
const SceneName = styled.div`
  font-size: var(--void-font-size-lg);
  font-weight: var(--void-font-weight-semibold);
  color: ${theme.textPrimary};
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
`;

// 场景状态标签
const Chip = styled.span`
  flex-shrink: 0;
  font-size: var(--void-font-size-xs);
  color: ${theme.textMuted};
  border: 1px solid ${theme.borderSoft};
  border-radius: 999px;
  padding: 1px 8px;
`;

// 场景元信息
const SceneMeta = styled.div`
  display: flex;
  align-items: center;
  gap: 8px;
  color: ${theme.textMuted};
  font-size: var(--void-font-size-xs);
`;

// 工具栏
const Toolbar = styled.div`
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
  padding: 0 24px 10px;
`;

// 工具组
const ToolGroup = styled.div`
  display: flex;
  align-items: center;
  gap: 4px;
`;

// 工具分隔线
const ToolDivider = styled.div`
  width: 1px;
  height: 18px;
  background: ${theme.borderSoft};
  margin: 0 4px;
`;

// 正文区
const Prose = styled.div`
  flex: 1;
  min-height: 0;
  display: flex;
  padding: 0 24px 12px;
`;

// 正文输入
const ProseInput = styled(Input.TextArea)`
  && {
    flex: 1;
    resize: none;
    font-size: var(--void-font-size-sm);
    line-height: 1.9;
  }
`;

// 空状态
const EmptyHint = styled.div`
  margin: auto;
  color: ${theme.textMuted};
  font-size: var(--void-font-size-sm);
`;

// 结果区容器
const ResultArea = styled.div`
  padding: 0 24px 10px;
  display: flex;
  flex-direction: column;
  gap: 8px;
`;

// 底部状态栏
const StatusBar = styled.footer`
  display: flex;
  align-items: center;
  gap: 16px;
  height: 32px;
  flex-shrink: 0;
  padding: 0 16px;
  border-top: 1px solid ${theme.borderSoft};
  background: ${theme.panel};
  color: ${theme.textMuted};
  font-size: var(--void-font-size-xs);
`;

// 状态栏占位
const StatusSpacer = styled.div`
  flex: 1;
`;

// 章节卡片
const ChapterCard = styled.div`
  border: 1px solid ${theme.borderSoft};
  border-radius: var(--void-radius-sm);
  padding: 6px;
  display: flex;
  flex-direction: column;
  gap: 4px;
`;

// 场景按钮
const SceneButton = styled.button<{ $active: boolean }>`
  flex: 1;
  min-width: 0;
  border: none;
  text-align: left;
  cursor: pointer;
  padding: 4px 6px;
  border-radius: var(--void-radius-sm);
  background: ${(p) => (p.$active ? theme.selected : 'transparent')};
  color: ${(p) => (p.$active ? theme.accent : theme.textPrimary)};
  font-size: var(--void-font-size-xs);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
`;

// 章节标题行
const ChapterHead = styled.div`
  display: flex;
  align-items: center;
  gap: 2px;
`;

// 场景行
const SceneRow = styled.div`
  display: flex;
  align-items: center;
  gap: 2px;
`;

// 行
const Row = styled.div`
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
`;

// 提示
const Hint = styled.div`
  color: ${theme.textMuted};
  font-size: var(--void-font-size-xs);
`;

// 错误
const ErrorText = styled(Hint)`
  color: ${theme.danger};
`;

// 任务结果
const ResultBox = styled.div`
  border: 1px solid ${theme.borderSoft};
  border-radius: var(--void-radius-sm);
  padding: 10px 12px;
  background: ${theme.panel};
  white-space: pre-wrap;
  color: ${theme.textPrimary};
  font-size: var(--void-font-size-sm);
  line-height: 1.7;
  max-height: 260px;
  overflow-y: auto;
`;

// 场景状态选项
const STATUS_OPTIONS: { value: WritingSceneStatus; label: string }[] = [
  { value: 'idea', label: '构思' },
  { value: 'beats', label: '节拍' },
  { value: 'draft', label: '草稿' },
  { value: 'revised', label: '修订' },
];

// 生成一个安全 ID（浏览器环境）
function newId(): string {
  return globalThis.crypto.randomUUID();
}

// Writing 编辑器属性
interface WritingEditorProps {
  // 窗口状态
  state: WritingWorkspaceController;
}

// Writing 编辑器
export function WritingEditor(props: WritingEditorProps): ReactElement {
  const { state } = props;
  const projectState = state.state;
  // 本地大纲副本
  const [outline, setOutline] = useState<WritingOutline | null>(null);
  // 本地正文副本
  const [text, setText] = useState('');
  // 项目标题
  const [title, setTitle] = useState('');
  // 模型选项
  const [models, setModels] = useState<{ id: string; name: string; loaded: boolean }[]>([]);
  // 保存中
  const [saving, setSaving] = useState(false);
  // 应用概要中
  const [applying, setApplying] = useState(false);
  // 停止生成请求中
  const [aborting, setAborting] = useState(false);
  // 应用任务正文中
  const [applyingText, setApplyingText] = useState(false);
  // 提示
  const [message, setMessage] = useState<string | null>(null);
  // 设定集窗口是否打开
  const [bibleOpen, setBibleOpen] = useState(false);
  // 状态追踪窗口是否打开
  const [stateOpen, setStateOpen] = useState(false);
  // 检查结果（按场景）
  const [checks, setChecks] = useState<Record<string, WritingCheckResult>>({});
  // 检查中
  const [checking, setChecking] = useState(false);
  // 历史版本窗口是否打开
  const [historyOpen, setHistoryOpen] = useState(false);
  // guided 向导窗口是否打开
  const [guidedOpen, setGuidedOpen] = useState(false);
  // 风格说明窗口是否打开
  const [styleOpen, setStyleOpen] = useState(false);
  // 角色访谈窗口是否打开
  const [interviewOpen, setInterviewOpen] = useState(false);
  // 导出窗口是否打开
  const [exportOpen, setExportOpen] = useState(false);

  // 项目变化时重置本地副本
  useEffect(() => {
    if (!projectState) return;
    setOutline(projectState.outline);
    setTitle(projectState.project.title);
  }, [projectState]);

  // 选中场景变化时载入正文
  useEffect(() => {
    if (!projectState || !state.selectedSceneId) {
      setText('');
      return;
    }
    setText(projectState.texts[state.selectedSceneId] ?? '');
  }, [projectState, state.selectedSceneId]);

  // 读取模型列表
  useEffect(() => {
    void Promise.all([
      localLlmApi.adventureModels().catch(() => []),
      localLlmApi
        .cloudState()
        .then((state) =>
          state.models.map((model) => ({
            id: `openrouter/${model.slug}`,
            name: `${model.info.name || model.slug}（OpenRouter）`,
            loaded: true,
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
              loaded: true,
            })),
        )
        .catch(() => []),
    ]).then(([local, cloud, remote]) => setModels([...local, ...cloud, ...remote]));
  }, []);

  // 读取已保存的检查结果
  useEffect(() => {
    if (!projectState) return;
    void localLlmApi
      .writingChecks(projectState.project.id)
      .then(setChecks)
      .catch(() => undefined);
  }, [projectState]);

  // 当前场景及其章节
  const current = useMemo(() => {
    if (!outline) return null;
    for (const chapter of outline.chapters) {
      const scene = chapter.scenes.find((item) => item.id === state.selectedSceneId);
      if (scene) return { chapter, scene };
    }
    return null;
  }, [outline, state.selectedSceneId]);

  // 更新当前场景
  const patchScene = useCallback(
    (patch: Partial<{
      title: string;
      beats: string;
      summary: string;
      status: WritingSceneStatus;
      targetWords: number | null;
      pov: string | null;
      present: string[];
      sticky: string[];
    }>) => {
      if (!outline || !current) return;
      setOutline({
        ...outline,
        chapters: outline.chapters.map((chapter) =>
          chapter.id === current.chapter.id
            ? {
                ...chapter,
                scenes: chapter.scenes.map((scene) =>
                  scene.id === current.scene.id ? { ...scene, ...patch } : scene,
                ),
              }
            : chapter,
        ),
      });
    },
    [current, outline],
  );

  // 更新当前章节
  const patchChapter = useCallback(
    (patch: Partial<{ title: string; act: string; summary: string }>) => {
      if (!outline || !current) return;
      setOutline({
        ...outline,
        chapters: outline.chapters.map((chapter) =>
          chapter.id === current.chapter.id ? { ...chapter, ...patch } : chapter,
        ),
      });
    },
    [current, outline],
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
                    title: `场景 ${chapter.scenes.length + 1}`,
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
      state.selectScene(sceneId);
    },
    [outline, state],
  );

  // 添加章节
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
          title: `第 ${outline.chapters.length + 1} 章`,
          act: '',
          summary: '',
          scenes: [
            {
              id: sceneId,
              title: '场景 1',
              beats: '',
              summary: '',
              status: 'idea',
              targetWords: null,
            },
          ],
        },
      ],
    });
    state.selectScene(sceneId);
  }, [outline, state]);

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
      if (state.selectedSceneId === sceneId) state.selectScene(remaining[0]?.id ?? null);
    },
    [outline, state],
  );

  // 删除章节
  const deleteChapter = useCallback(
    (chapterId: string) => {
      if (!outline) return;
      const chapters = outline.chapters.filter((item) => item.id !== chapterId);
      const removed = outline.chapters.find((item) => item.id === chapterId);
      setOutline({ ...outline, chapters });
      if (removed?.scenes.some((scene) => scene.id === state.selectedSceneId)) {
        state.selectScene(chapters[0]?.scenes[0]?.id ?? null);
      }
    },
    [outline, state],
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
    [outline],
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
    [outline],
  );

  // 保存大纲
  const saveOutline = useCallback(async () => {
    if (!outline) return;
    setSaving(true);
    setMessage(null);
    await state.saveOutline(outline);
    setSaving(false);
    setMessage('大纲已保存');
  }, [outline, state]);

  // 保存正文
  const saveText = useCallback(async () => {
    if (!state.selectedSceneId) return;
    setSaving(true);
    setMessage(null);
    await state.saveScene(state.selectedSceneId, text);
    setSaving(false);
    setMessage('正文已保存');
  }, [state, text]);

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
      setMessage('检查失败');
    } finally {
      setChecking(false);
    }
  }, [checking, projectState, state.selectedSceneId]);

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
      return;
    }
    setOutline(next);
    await state.saveOutline(next);
    state.clearJob();
    setApplying(false);
  }, [applying, current, outline, state]);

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
        setMessage('忽略失败');
      }
    },
    [projectState, state.selectedSceneId],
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

  if (!projectState || !outline) {
    return <Wrap />;
  }

  const running = state.job !== null && ['queued', 'preparing', 'writing'].includes(state.job.status);
  const checkResult = state.selectedSceneId ? (checks[state.selectedSceneId] ?? null) : null;
  const statusLabel = current
    ? (STATUS_OPTIONS.find((item) => item.value === current.scene.status)?.label ?? '')
    : '';

  return (
    <Wrap>
      <Header>
        <Button
          type="text"
          shape="circle"
          size="small"
          icon={<ArrowLeftOutlined />}
          title="返回项目列表"
          aria-label="返回项目列表"
          onClick={state.closeProject}
        />
        <TitleInput
          size="small"
          value={title}
          aria-label="项目标题"
          onChange={(event) => setTitle(event.target.value)}
          onBlur={saveTitle}
          onPressEnter={saveTitle}
        />
        <Select
          size="small"
          value={projectState.project.modelId ?? ''}
          options={[
            { value: '', label: '使用当前已加载的模型' },
            ...models.map((item) => ({
              value: item.id,
              label: `${item.name}${item.loaded ? '（已加载）' : ''}`,
            })),
          ]}
          onChange={(value: string) => void state.updateProject({ modelId: value || null })}
        />
        <HeaderSpacer />
        <Button
          type="text"
          shape="circle"
          size="small"
          icon={<BookOutlined />}
          title="设定集"
          aria-label="设定集"
          onClick={() => setBibleOpen(true)}
        />
        <Button
          type="text"
          shape="circle"
          size="small"
          icon={<DatabaseOutlined />}
          title="状态追踪"
          aria-label="状态追踪"
          onClick={() => setStateOpen(true)}
        />
        <Button
          type="text"
          shape="circle"
          size="small"
          icon={<HistoryOutlined />}
          title="历史版本"
          aria-label="历史版本"
          onClick={() => setHistoryOpen(true)}
        />
        <Button
          type="text"
          shape="circle"
          size="small"
          icon={<CompassOutlined />}
          title="写作向导"
          aria-label="写作向导"
          onClick={() => setGuidedOpen(true)}
        />
        <Button
          type="text"
          shape="circle"
          size="small"
          icon={<BgColorsOutlined />}
          title="风格说明"
          aria-label="风格说明"
          onClick={() => setStyleOpen(true)}
        />
        <Button
          type="text"
          shape="circle"
          size="small"
          icon={<MessageOutlined />}
          title="角色访谈"
          aria-label="角色访谈"
          onClick={() => setInterviewOpen(true)}
        />
      </Header>
      <ModeReloadBar mode="writing" modelId={projectState.project.modelId} />
      {projectState.changed ? (
        <StatusBar role="alert" aria-label="外部改动提示">
          <span>
            检测到外部改动：
            {projectState.changed.project ? '项目信息 ' : ''}
            {projectState.changed.outline ? '大纲 ' : ''}
            {projectState.changed.scenes.length ? `${projectState.changed.scenes.length} 个场景正文 ` : ''}
            ，以上显示的是磁盘上的最新内容。
          </span>
        </StatusBar>
      ) : null}
      <Body>
        <Side>
          {outline.chapters.map((chapter) => (
            <ChapterCard key={chapter.id}>
              <ChapterHead>
                <Input
                  size="small"
                  value={chapter.title}
                  onChange={(event) =>
                    setOutline({
                      ...outline,
                      chapters: outline.chapters.map((item) =>
                        item.id === chapter.id ? { ...item, title: event.target.value } : item,
                      ),
                    })
                  }
                />
                <Button
                  type="text"
                  shape="circle"
                  size="small"
                  icon={<ArrowUpOutlined />}
                  title="上移章节"
                  aria-label={`上移章节 ${chapter.title || ''}`}
                  disabled={outline.chapters[0]?.id === chapter.id}
                  onClick={() => moveChapter(chapter.id, -1)}
                />
                <Button
                  type="text"
                  shape="circle"
                  size="small"
                  icon={<ArrowDownOutlined />}
                  title="下移章节"
                  aria-label={`下移章节 ${chapter.title || ''}`}
                  disabled={outline.chapters[outline.chapters.length - 1]?.id === chapter.id}
                  onClick={() => moveChapter(chapter.id, 1)}
                />
                <Popconfirm
                  title="删除这一章？"
                  description="章节里的场景会一起从大纲中移除。"
                  okText="删除"
                  cancelText="取消"
                  onConfirm={() => deleteChapter(chapter.id)}
                >
                  <Button
                    type="text"
                    shape="circle"
                    size="small"
                    icon={<DeleteOutlined />}
                    title="删除章节"
                    aria-label={`删除章节 ${chapter.title || ''}`}
                  />
                </Popconfirm>
              </ChapterHead>
              {chapter.scenes.map((scene, sceneIndex) => (
                <SceneRow key={scene.id}>
                  <SceneButton
                    type="button"
                    $active={scene.id === state.selectedSceneId}
                    onClick={() => state.selectScene(scene.id)}
                  >
                    {scene.title || '未命名场景'}
                  </SceneButton>
                  <Button
                    type="text"
                    shape="circle"
                    size="small"
                    icon={<ArrowUpOutlined />}
                    title="上移场景"
                    aria-label={`上移场景 ${scene.title || ''}`}
                    disabled={
                      outline.chapters[0]?.id === chapter.id && sceneIndex === 0
                    }
                    onClick={() => moveScene(chapter.id, scene.id, -1)}
                  />
                  <Button
                    type="text"
                    shape="circle"
                    size="small"
                    icon={<ArrowDownOutlined />}
                    title="下移场景"
                    aria-label={`下移场景 ${scene.title || ''}`}
                    disabled={
                      outline.chapters[outline.chapters.length - 1]?.id === chapter.id &&
                      sceneIndex === chapter.scenes.length - 1
                    }
                    onClick={() => moveScene(chapter.id, scene.id, 1)}
                  />
                  <Popconfirm
                    title="删除这个场景？"
                    description="场景正文文件会保留，但不再出现在大纲中。"
                    okText="删除"
                    cancelText="取消"
                    onConfirm={() => deleteScene(chapter.id, scene.id)}
                  >
                    <Button
                      type="text"
                      shape="circle"
                      size="small"
                      icon={<DeleteOutlined />}
                      title="删除场景"
                      aria-label={`删除场景 ${scene.title || ''}`}
                    />
                  </Popconfirm>
                </SceneRow>
              ))}
              <Button
                size="small"
                type="text"
                icon={<PlusOutlined />}
                onClick={() => addScene(chapter.id)}
              >
                添加场景
              </Button>
            </ChapterCard>
          ))}
          <Button size="small" icon={<PlusOutlined />} onClick={addChapter}>
            添加章节
          </Button>
          <Button size="small" icon={<SaveOutlined />} loading={saving} onClick={() => void saveOutline()}>
            保存大纲
          </Button>
        </Side>
        <Main>
          {current ? (
            <>
              <SceneBar>
                <SceneHeading>
                  <SceneName>{current.scene.title || '未命名场景'}</SceneName>
                  <Chip>{statusLabel}</Chip>
                </SceneHeading>
                <SceneMeta>
                  <span>{text.length} 字</span>
                  <Button
                    type="primary"
                    size="small"
                    icon={<SaveOutlined />}
                    loading={saving}
                    onClick={() => void saveText()}
                  >
                    保存正文
                  </Button>
                </SceneMeta>
              </SceneBar>
              <Toolbar role="toolbar" aria-label="写作动作">
                <ToolGroup role="group" aria-label="写作">
                  <Button
                    size="small"
                    icon={<EditOutlined />}
                    loading={running}
                    disabled={running}
                    onClick={() => void state.startWrite('draft')}
                  >
                    起草
                  </Button>
                  <Button
                    size="small"
                    icon={<ThunderboltOutlined />}
                    loading={running}
                    disabled={running}
                    title="先计划后成稿，两次模型调用"
                    aria-label="一键成稿"
                    onClick={() => void state.startWrite('scene')}
                  >
                    一键成稿
                  </Button>
                  <Button
                    size="small"
                    icon={<PlayCircleOutlined />}
                    disabled={running}
                    onClick={() => void state.startWrite('continue')}
                  >
                    续写
                  </Button>
                  <Button
                    size="small"
                    icon={<MessageOutlined />}
                    disabled={running}
                    onClick={() => void state.startWrite('dialogue')}
                  >
                    对话
                  </Button>
                </ToolGroup>
                <ToolDivider />
                <ToolGroup role="group" aria-label="改写">
                  <Button
                    size="small"
                    icon={<EditOutlined />}
                    disabled={running}
                    onClick={() => void state.startWrite('rewrite')}
                  >
                    改写
                  </Button>
                  <Button
                    size="small"
                    icon={<ExpandOutlined />}
                    disabled={running}
                    onClick={() => void state.startWrite('expand')}
                  >
                    扩写
                  </Button>
                  <Button
                    size="small"
                    icon={<CompressOutlined />}
                    disabled={running}
                    onClick={() => void state.startWrite('condense')}
                  >
                    压缩
                  </Button>
                </ToolGroup>
                <ToolDivider />
                <ToolGroup role="group" aria-label="总结">
                  <Button
                    size="small"
                    icon={<FileTextOutlined />}
                    disabled={running}
                    onClick={() => void state.startWrite('summarizeScene')}
                  >
                    总结场景
                  </Button>
                  <Button
                    size="small"
                    icon={<ReadOutlined />}
                    disabled={running}
                    onClick={() => void state.startWrite('summarizeChapter')}
                  >
                    总结章节
                  </Button>
                </ToolGroup>
                <ToolDivider />
                <Button
                  size="small"
                  icon={<SafetyCertificateOutlined />}
                  loading={checking}
                  disabled={checking || running}
                  onClick={() => void runCheck()}
                >
                  检查连续性
                </Button>
                {running ? (
                  <Button
                    size="small"
                    danger
                    icon={<StopOutlined />}
                    title="停止当前生成"
                    aria-label="停止生成"
                    disabled={aborting}
                    onClick={() => void abortJob()}
                  >
                    停止
                  </Button>
                ) : null}
              </Toolbar>
              <ResultArea>
                {state.job ? (
                  <Hint>
                    任务状态：{state.job.status}
                    {state.job.error ? ` · ${state.job.error}` : ''}
                    {state.job.warnings.length ? ` · ${state.job.warnings.join(' ')}` : ''}
                  </Hint>
                ) : null}
                {state.job?.status === 'done' && state.job.text ? (
                  <>
                    <ResultBox aria-label="模型生成的正文">{state.job.text}</ResultBox>
                    {state.job.kind === 'summarizeScene' || state.job.kind === 'summarizeChapter' ? (
                      <Row>
                        <Button type="primary" size="small" loading={applying} disabled={applying} onClick={() => void applySummary()}>
                          {state.job.kind === 'summarizeScene' ? '写入场景概要' : '写入章节概要'}
                        </Button>
                        <Button size="small" onClick={state.clearJob}>
                          放弃
                        </Button>
                      </Row>
                    ) : (
                      <Row>
                        <Button
                          type="primary"
                          size="small"
                          loading={applyingText}
                          disabled={applyingText}
                          onClick={() => void applyResult('append')}
                        >
                          追加到正文
                        </Button>
                        <Button size="small" loading={applyingText} disabled={applyingText} onClick={() => void applyResult('replace')}>
                          替换正文
                        </Button>
                        <Button size="small" onClick={state.clearJob}>
                          放弃
                        </Button>
                      </Row>
                    )}
                  </>
                ) : null}
                {message ? <Hint>{message}</Hint> : null}
                {state.error ? <ErrorText>{state.error}</ErrorText> : null}
              </ResultArea>
              <Prose>
                <ProseInput
                  value={text}
                  placeholder="在这里写正文，或用上方按钮让模型起草、续写与改写……"
                  onChange={(event) => setText(event.target.value)}
                />
              </Prose>
            </>
          ) : (
            <EmptyHint>在左侧选择或添加一个场景。</EmptyHint>
          )}
        </Main>
        <WritingSidePanel
          chapter={current?.chapter ?? null}
          scene={current?.scene ?? null}
          outline={outline}
          sceneId={state.selectedSceneId}
          checkResult={checkResult}
          stateFacts={projectState.state ?? []}
          bible={projectState.bible ?? []}
          wordCount={text.length}
          checking={checking}
          promptPreview={promptPreview}
          triggered={triggered}
          textHash={textHash}
          onPatchScene={patchScene}
          onPatchChapter={patchChapter}
          onRunCheck={() => void runCheck()}
          onDismissFinding={(index) => void dismissFinding(index)}
          onOpenState={() => setStateOpen(true)}
          onOpenBible={() => setBibleOpen(true)}
          onOpenGuided={() => setGuidedOpen(true)}
          onOpenStyle={() => setStyleOpen(true)}
          onOpenInterview={() => setInterviewOpen(true)}
          onOpenHistory={() => setHistoryOpen(true)}
          onOpenExport={() => setExportOpen(true)}
        />
      </Body>
      <StatusBar role="status" aria-label="写作状态栏">
        <span>本场景 {stats.scene.toLocaleString('en-US')} 字</span>
        <span>本章 {stats.chapter.toLocaleString('en-US')} 字</span>
        <span>全书 {stats.book.toLocaleString('en-US')} 字</span>
        <StatusSpacer />
        <span>{saving ? '保存中…' : message ? message : '已保存'}</span>
      </StatusBar>
      {projectState ? (
        <WritingBibleDialog
          open={bibleOpen}
          onClose={() => setBibleOpen(false)}
          projectId={projectState.project.id}
          bible={projectState.bible ?? []}
          onChanged={() => {
            void state.refreshProject();
          }}
        />
      ) : null}
      {projectState ? (
        <WritingStateDialog
          open={stateOpen}
          onClose={() => setStateOpen(false)}
          projectId={projectState.project.id}
          state={projectState.state ?? []}
          bible={projectState.bible ?? []}
          outline={projectState.outline}
          currentSceneId={state.selectedSceneId}
          onChanged={() => {
            void state.refreshProject();
          }}
        />
      ) : null}
      {projectState ? (
        <WritingHistoryDialog
          open={historyOpen}
          onClose={() => setHistoryOpen(false)}
          projectId={projectState.project.id}
          sceneId={state.selectedSceneId}
          onRestored={(restored) => {
            setText(restored);
            void state.refreshProject();
          }}
        />
      ) : null}
      {projectState ? (
        <WritingGuidedDialog
          open={guidedOpen}
          onClose={() => setGuidedOpen(false)}
          projectId={projectState.project.id}
          state={projectState}
          saveOutline={state.saveOutline}
          selectScene={state.selectScene}
          refreshProject={state.refreshProject}
        />
      ) : null}
      {projectState ? (
        <WritingStyleDialog
          open={styleOpen}
          onClose={() => setStyleOpen(false)}
          projectId={projectState.project.id}
          style={projectState.style ?? ''}
          onSaved={() => {
            void state.refreshProject();
          }}
        />
      ) : null}
      {projectState ? (
        <WritingInterviewDialog
          open={interviewOpen}
          onClose={() => setInterviewOpen(false)}
          projectId={projectState.project.id}
          bible={projectState.bible ?? []}
        />
      ) : null}
      {projectState ? (
        <WritingExportDialog
          open={exportOpen}
          onClose={() => setExportOpen(false)}
          projectId={projectState.project.id}
        />
      ) : null}
    </Wrap>
  );
}
