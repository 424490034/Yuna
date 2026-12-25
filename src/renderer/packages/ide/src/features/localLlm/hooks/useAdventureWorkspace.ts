/**
 * Adventure 模式窗口状态：冒险列表、当前冒险、位置、生成任务与轮询。
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type {
  Adventure,
  AdventureJob,
  AdventureMeta,
  AdventureSetup,
  NodeInput,
} from '../../../../../../../shared/localLlm/adventure';
import { localLlmApi, type LocalLlmApi } from '../apis/localLlmApi';
import { useLocalLlmT } from '../i18n/useLocalLlmT';

// 运行中的任务状态
const RUNNING: AdventureJob['status'][] = ['queued', 'preparing', 'waiting', 'writing', 'choosing'];

// Adventure 窗口控制器
export interface AdventureWorkspaceController {
  // 冒险列表
  list: AdventureMeta[];
  // 列表是否已读取
  loaded: boolean;
  // 当前打开的冒险
  adv: Adventure | null;
  // 当前阅读位置
  position: string | null;
  // 当前任务
  job: AdventureJob | null;
  // 操作进行中
  busy: boolean;
  // 错误提示
  error: string | null;
  // 读取列表
  refreshList: () => Promise<void>;
  // 打开冒险
  open: (id: string) => Promise<void>;
  // 关闭冒险
  close: () => void;
  // 新建冒险并开始开篇
  create: (setup: Partial<AdventureSetup>) => Promise<boolean>;
  // 开始一局
  play: (input: NodeInput) => Promise<void>;
  // 选择选项
  choose: (choiceId: string, text: string) => Promise<void>;
  // 重试段落或选项
  retry: (nodeId: string, what: 'passage' | 'choices') => Promise<void>;
  // 中止任务
  abort: () => Promise<void>;
  // 切换位置
  go: (nodeId: string) => void;
  // 删除冒险
  remove: (id: string) => Promise<void>;
  // 清除错误
  dismissError: () => void;
}

// 计算冒险的起始位置
function startPosition(adv: Adventure): string | null {
  if (adv.currentId && adv.nodes[adv.currentId]) return adv.currentId;
  if (adv.rootId && adv.nodes[adv.rootId]) return adv.rootId;
  return null;
}

// 是否运行中
function isRunning(job: AdventureJob | null): boolean {
  return job !== null && RUNNING.includes(job.status);
}

// Adventure 窗口状态钩子
export function useAdventureWorkspace(api: LocalLlmApi = localLlmApi): AdventureWorkspaceController {
  // 界面翻译函数
  const t = useLocalLlmT();
  // 冒险列表
  const [list, setList] = useState<AdventureMeta[]>([]);
  // 列表已读取
  const [loaded, setLoaded] = useState(false);
  // 当前冒险
  const [adv, setAdv] = useState<Adventure | null>(null);
  // 当前阅读位置
  const [position, setPosition] = useState<string | null>(null);
  // 当前任务
  const [job, setJob] = useState<AdventureJob | null>(null);
  // 操作进行中
  const [busy, setBusy] = useState(false);
  // 错误提示
  const [error, setError] = useState<string | null>(null);
  // 已处理结束任务的任务 ID
  const finishedRef = useRef<string | null>(null);
  // 当前冒险引用
  const advRef = useRef<Adventure | null>(null);
  advRef.current = adv;
  // 当前任务引用
  const jobRef = useRef<AdventureJob | null>(null);
  jobRef.current = job;
  // 启动/重试请求在途同步锁（请求未返回前防双击或连点并发启动多个模型任务）
  const startingRef = useRef(false);

  // 读取冒险列表
  const refreshList = useCallback(async () => {
    try {
      const items = await api.adventureList();
      setList(items);
    } catch {
      setError(t('llm.无法读取冒险列表'));
    } finally {
      setLoaded(true);
    }
  }, [api, t]);

  // 读取任务列表并选出当前任务
  const readJob = useCallback(
    async (adventureId: string, jobId: string | null): Promise<AdventureJob | null> => {
      const jobs = await api.adventureJobs(adventureId);
      if (jobId) {
        return jobs.find((item) => item.id === jobId) ?? jobs[jobs.length - 1] ?? null;
      }
      return jobs[jobs.length - 1] ?? null;
    },
    [api],
  );

  // 打开冒险
  const open = useCallback(
    async (id: string) => {
      setBusy(true);
      setError(null);
      try {
        const loadedAdv = await api.adventureGet(id);
        setAdv(loadedAdv);
        setPosition(startPosition(loadedAdv));
        const latest = await readJob(id, null).catch(() => null);
        finishedRef.current = latest && !isRunning(latest) ? latest.id : null;
        setJob(latest);
      } catch {
        setError(t('llm.无法打开这个冒险'));
      } finally {
        setBusy(false);
      }
    },
    [api, readJob, t],
  );

  // 关闭冒险
  const close = useCallback(() => {
    setAdv(null);
    setPosition(null);
    setJob(null);
    void refreshList();
  }, [refreshList]);

  // 开始一局
  const startPlay = useCallback(
    async (adventureId: string, parentId: string | null, input: NodeInput) => {
      if (startingRef.current || isRunning(jobRef.current)) return;
      startingRef.current = true;
      setBusy(true);
      try {
        const started = await api.adventurePlay({ adventureId, parentId, input });
        setJob(started);
        finishedRef.current = null;
      } catch {
        setError(t('llm.无法开始生成'));
      } finally {
        startingRef.current = false;
        setBusy(false);
      }
    },
    [api, t],
  );

  // 新建冒险并开始开篇
  const create = useCallback(
    async (setup: Partial<AdventureSetup>): Promise<boolean> => {
      setBusy(true);
      setError(null);
      try {
        const created = await api.adventureCreate(setup);
        setAdv(created);
        setPosition(null);
        setJob(null);
        finishedRef.current = null;
        await startPlay(created.id, null, { kind: 'start' });
        return true;
      } catch {
        setError(t('llm.无法创建冒险'));
        return false;
      } finally {
        setBusy(false);
      }
    },
    [api, startPlay, t],
  );

  // 开始一局
  const play = useCallback(
    async (input: NodeInput) => {
      const current = advRef.current;
      if (!current || isRunning(jobRef.current)) return;
      await startPlay(current.id, position, input);
    },
    [position, startPlay],
  );

  // 选择选项
  const choose = useCallback(
    async (choiceId: string, text: string) => {
      await play({ kind: 'choice', choiceId, text });
    },
    [play],
  );

  // 重试段落或选项
  const retry = useCallback(
    async (nodeId: string, what: 'passage' | 'choices') => {
      const current = advRef.current;
      if (!current || isRunning(jobRef.current) || startingRef.current) return;
      startingRef.current = true;
      setBusy(true);
      try {
        const started = await api.adventureRetry({ adventureId: current.id, nodeId, what });
        setJob(started);
        finishedRef.current = null;
      } catch {
        setError(t('llm.无法重试'));
      } finally {
        startingRef.current = false;
        setBusy(false);
      }
    },
    [api, t],
  );

  // 中止任务
  const abort = useCallback(async () => {
    const current = jobRef.current;
    if (!current) return;
    try {
      await api.adventureAbort(current.id);
    } catch {
      setError(t('llm.无法中止任务'));
    }
  }, [api, t]);

  // 切换位置
  const go = useCallback(
    (nodeId: string) => {
      const current = advRef.current;
      if (!current) return;
      setPosition(nodeId);
      void api.adventureSetCurrent(current.id, nodeId).catch(() => undefined);
    },
    [api],
  );

  // 删除冒险
  const remove = useCallback(
    async (id: string) => {
      try {
        await api.adventureDelete(id);
        if (advRef.current?.id === id) {
          setAdv(null);
          setPosition(null);
          setJob(null);
        }
        await refreshList();
      } catch {
        setError(t('llm.无法删除这个冒险'));
      }
    },
    [api, refreshList, t],
  );

  // 清除错误
  const dismissError = useCallback(() => setError(null), []);

  // 打开窗口时读取列表
  useEffect(() => {
    void refreshList();
  }, [refreshList]);

  // 运行中的任务轮询
  useEffect(() => {
    const active = job;
    const current = adv;
    if (!active || !current || !RUNNING.includes(active.status)) return;
    const timer = setInterval(() => {
      void readJob(current.id, active.id)
        .then((latest) => {
          if (latest) setJob(latest);
        })
        .catch(() => undefined);
    }, 700);
    return () => clearInterval(timer);
  }, [adv, job, readJob]);

  // 任务结束后重新读取冒险与列表
  useEffect(() => {
    if (!job || !adv || RUNNING.includes(job.status)) return;
    if (finishedRef.current === job.id) return;
    finishedRef.current = job.id;
    void api
      .adventureGet(adv.id)
      .then((fresh) => {
        setAdv(fresh);
        setPosition((previous) => {
          if (job.resultNodeId && fresh.nodes[job.resultNodeId]) return job.resultNodeId;
          if (previous && fresh.nodes[previous]) return previous;
          return startPosition(fresh);
        });
        void refreshList();
      })
      .catch(() => undefined);
  }, [adv, api, job, refreshList]);

  return useMemo(
    () => ({
      list,
      loaded,
      adv,
      position,
      job,
      busy,
      error,
      refreshList,
      open,
      close,
      create,
      play,
      choose,
      retry,
      abort,
      go,
      remove,
      dismissError,
    }),
    [abort, adv, busy, choose, close, create, dismissError, error, go, job, list, loaded, open, play, position, refreshList, remove, retry],
  );
}
