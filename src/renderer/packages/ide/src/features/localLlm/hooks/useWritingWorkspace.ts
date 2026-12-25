/**
 * Writing 模式窗口状态：项目列表、当前项目、选中场景、写作任务与轮询。
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { checkTextHash } from '../../../../../../../shared/localLlm/writingChecks';
import type {
  WritingJob,
  WritingJobKind,
  WritingOutline,
  WritingProjectState,
  WritingProjectSummary,
} from '../../../../../../../shared/localLlm/writing';
import { localLlmApi, type LocalLlmApi } from '../apis/localLlmApi';
import { useLocalLlmT } from '../i18n/useLocalLlmT';

// 运行中的任务状态
const RUNNING: WritingJob['status'][] = ['queued', 'preparing', 'writing'];

// Writing 窗口控制器
export interface WritingWorkspaceController {
  // 项目列表
  list: WritingProjectSummary[];
  // 列表是否已读取
  loaded: boolean;
  // 当前项目状态
  state: WritingProjectState | null;
  // 当前选中的场景
  selectedSceneId: string | null;
  // 当前任务
  job: WritingJob | null;
  // 操作进行中
  busy: boolean;
  // 生成任务启动请求在途（用于禁用启动按钮防双击）
  starting: boolean;
  // 错误提示
  error: string | null;
  // 读取列表
  refreshList: () => Promise<void>;
  // 打开项目
  openProject: (id: string) => Promise<void>;
  // 重新读取当前项目
  refreshProject: () => Promise<void>;
  // 关闭项目
  closeProject: () => void;
  // 创建项目
  createProject: (title: string) => Promise<boolean>;
  // 更新项目
  updateProject: (patch: { title?: string; modelId?: string | null }) => Promise<void>;
  // 保存大纲
  saveOutline: (outline: WritingOutline) => Promise<boolean>;
  // 保存场景正文
  saveScene: (sceneId: string, text: string) => Promise<boolean>;
  // 删除项目
  deleteProject: (id: string) => Promise<void>;
  // 选中场景
  selectScene: (sceneId: string | null) => void;
  // 开始写作任务
  startWrite: (kind: WritingJobKind, webSearch?: boolean) => Promise<void>;
  // 中止任务
  abort: () => Promise<void>;
  // 把任务结果写入正文
  applyJobResult: (mode: 'append' | 'replace') => Promise<void>;
  // 放弃任务结果
  clearJob: () => void;
  // 清除错误
  dismissError: () => void;
}

// 是否运行中
function isRunning(job: WritingJob | null): boolean {
  return job !== null && RUNNING.includes(job.status);
}

// Writing 窗口状态钩子
export function useWritingWorkspace(api: LocalLlmApi = localLlmApi): WritingWorkspaceController {
  // 翻译函数
  const t = useLocalLlmT();
  // 项目列表
  const [list, setList] = useState<WritingProjectSummary[]>([]);
  // 列表已读取
  const [loaded, setLoaded] = useState(false);
  // 当前项目状态
  const [state, setState] = useState<WritingProjectState | null>(null);
  // 当前场景
  const [selectedSceneId, setSelectedSceneId] = useState<string | null>(null);
  // 当前任务
  const [job, setJob] = useState<WritingJob | null>(null);
  // 操作进行中
  const [busy, setBusy] = useState(false);
  // 错误提示
  const [error, setError] = useState<string | null>(null);
  // 当前项目引用
  const stateRef = useRef<WritingProjectState | null>(null);
  stateRef.current = state;
  // 当前任务引用
  const jobRef = useRef<WritingJob | null>(null);
  jobRef.current = job;
  // 生成任务启动在途同步锁（请求未返回前防连点并发启动）
  const startingRef = useRef(false);
  // 生成任务启动在途状态
  const [starting, setStarting] = useState(false);

  // 读取项目列表
  const refreshList = useCallback(async () => {
    try {
      setList(await api.writingList());
    } catch {
      setError(t('llm.无法读取写作项目列表'));
    } finally {
      setLoaded(true);
    }
  }, [api, t]);

  // 打开项目
  const openProject = useCallback(
    async (id: string) => {
      setBusy(true);
      setError(null);
      try {
        const loadedState = await api.writingGet(id);
        setState(loadedState);
        const firstScene = loadedState.outline.chapters[0]?.scenes[0]?.id ?? null;
        setSelectedSceneId(firstScene);
        setJob(null);
      } catch {
        setError(t('llm.无法打开这个写作项目'));
      } finally {
        setBusy(false);
      }
    },
    [api, t],
  );

  // 关闭项目
  const closeProject = useCallback(() => {
    setState(null);
    setSelectedSceneId(null);
    setJob(null);
    void refreshList();
  }, [refreshList]);

  // 重新读取当前项目（例如设定集变更后）
  const refreshProject = useCallback(async () => {
    const current = stateRef.current;
    if (!current) return;
    try {
      const fresh = await api.writingGet(current.project.id);
      setState(fresh);
    } catch {
      setError(t('llm.无法读取写作项目'));
    }
  }, [api, t]);

  // 创建项目
  const createProject = useCallback(
    async (title: string): Promise<boolean> => {
      setBusy(true);
      setError(null);
      try {
        const project = await api.writingCreate(title);
        await refreshList();
        await openProject(project.id);
        return true;
      } catch {
        setError(t('llm.无法创建写作项目'));
        return false;
      } finally {
        setBusy(false);
      }
    },
    [api, openProject, refreshList, t],
  );

  // 更新项目
  const updateProject = useCallback(
    async (patch: { title?: string; modelId?: string | null }) => {
      const current = stateRef.current;
      if (!current) return;
      try {
        const project = await api.writingUpdate(current.project.id, patch);
        setState((previous) => (previous ? { ...previous, project } : previous));
      } catch {
        setError(t('llm.无法更新项目设置'));
      }
    },
    [api, t],
  );

  // 保存大纲
  const saveOutline = useCallback(
    async (outline: WritingOutline) => {
      const current = stateRef.current;
      if (!current) return false;
      try {
        const saved = await api.writingSaveOutline(current.project.id, outline);
        setState((previous) => (previous ? { ...previous, outline: saved } : previous));
        return true;
      } catch {
        setError(t('llm.无法保存大纲'));
        return false;
      }
    },
    [api, t],
  );

  // 保存场景正文
  const saveScene = useCallback(
    async (sceneId: string, text: string) => {
      const current = stateRef.current;
      if (!current) return false;
      try {
        const result = await api.writingSaveScene(
          current.project.id,
          sceneId,
          text,
          checkTextHash(current.texts[sceneId] ?? ''),
        );
        if (!result.saved) {
          setError(t('llm.场景正文在别处被改动，本次保存已跳过；请刷新项目后再编辑。'));
          return false;
        }
        setState((previous) =>
          previous
            ? { ...previous, texts: { ...previous.texts, [sceneId]: text } }
          : previous,
        );
        return true;
      } catch {
        setError(t('llm.无法保存场景正文'));
        return false;
      }
    },
    [api, t],
  );

  // 删除项目
  const deleteProject = useCallback(
    async (id: string) => {
      try {
        await api.writingDelete(id);
        if (stateRef.current?.project.id === id) {
          setState(null);
          setSelectedSceneId(null);
          setJob(null);
        }
        await refreshList();
      } catch {
        setError(t('llm.无法删除这个写作项目'));
      }
    },
    [api, refreshList, t],
  );

  // 选中场景
  const selectScene = useCallback((sceneId: string | null) => setSelectedSceneId(sceneId), []);

  // 开始写作任务
  const startWrite = useCallback(
    async (kind: WritingJobKind, webSearch?: boolean) => {
      const current = stateRef.current;
      if (!current || !selectedSceneId || isRunning(jobRef.current) || startingRef.current) return;
      startingRef.current = true;
      setStarting(true);
      try {
        setJob(await api.writingStart(current.project.id, selectedSceneId, kind, webSearch));
      } catch {
        setError(t('llm.无法开始生成'));
      } finally {
        startingRef.current = false;
        setStarting(false);
      }
    },
    [api, selectedSceneId, t],
  );

  // 中止任务
  const abort = useCallback(async () => {
    const current = jobRef.current;
    if (!current) return;
    try {
      await api.writingAbort(current.id);
    } catch {
      setError(t('llm.无法中止任务'));
    }
  }, [api, t]);

  // 把任务结果写入正文
  const applyJobResult = useCallback(
    async (mode: 'append' | 'replace') => {
      const current = stateRef.current;
      const finished = jobRef.current;
      if (!current || !finished || !finished.text) return;
      const previousText = current.texts[finished.sceneId] ?? '';
      const nextText =
        mode === 'append'
          ? `${previousText}${previousText && !previousText.endsWith('\n') ? '\n\n' : ''}${finished.text}`
          : finished.text;
      const saved = await saveScene(finished.sceneId, nextText);
      // 保存成功才清空结果面板；冲突或失败时保留生成文本供重试
      if (saved) setJob(null);
    },
    [saveScene],
  );

  // 放弃任务结果
  const clearJob = useCallback(() => setJob(null), []);

  // 清除错误
  const dismissError = useCallback(() => setError(null), []);

  // 打开窗口时读取列表
  useEffect(() => {
    void refreshList();
  }, [refreshList]);

  // 运行中的任务轮询
  useEffect(() => {
    const active = job;
    const current = state;
    if (!active || !current || !RUNNING.includes(active.status)) return;
    const timer = setInterval(() => {
      void api
        .writingJobs(current.project.id)
        .then((jobs) => {
          const latest = jobs.find((item) => item.id === active.id) ?? jobs[jobs.length - 1];
          if (latest) setJob(latest);
        })
        .catch(() => undefined);
    }, 700);
    return () => clearInterval(timer);
  }, [api, job, state]);

  return useMemo(
    () => ({
      list,
      loaded,
      state,
      selectedSceneId,
      job,
      busy,
      starting,
      error,
      refreshList,
      openProject,
      refreshProject,
      closeProject,
      createProject,
      updateProject,
      saveOutline,
      saveScene,
      deleteProject,
      selectScene,
      startWrite,
      abort,
      applyJobResult,
      clearJob,
      dismissError,
    }),
    [
      abort,
      applyJobResult,
      busy,
      starting,
      clearJob,
      closeProject,
      createProject,
      deleteProject,
      dismissError,
      error,
      job,
      list,
      loaded,
      openProject,
      refreshList,
      refreshProject,
      saveOutline,
      saveScene,
      selectedSceneId,
      selectScene,
      startWrite,
      state,
      updateProject,
    ],
  );
}
