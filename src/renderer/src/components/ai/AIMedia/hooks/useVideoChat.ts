import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { message } from 'antd';
import type { AIMediaMessage, AIMediaTask, VideoProviderKey } from '../types';
import { extractAssets, extractTaskId, toErrorMessage } from '../utils/extract';
import { createId } from '../utils/id';
import { startPolling } from '../utils/polling';
import { useAIMediaModelContext } from '../providers/aiModel';
import { useLatestStorageValue } from '../../../../hooks/useLatestStorageValue';
import { useSoraGenerate } from '../../../../apis/ai/video/sora';
import type { SoraGenerateRequest } from '../../../../../../main/utils/nodeServer/server/ai/video/sora/generate';
import {
  useKlingText2Video,
  useKlingImage2Video,
  useKlingGetTask,
} from '../../../../apis/ai/video/kling';
import type { KlingText2VideoRequest } from '../../../../../../main/utils/nodeServer/server/ai/video/kling/text2video';
import type { KlingImage2VideoRequest } from '../../../../../../main/utils/nodeServer/server/ai/video/kling/image2video';
import type { KlingGetTaskRequest } from '../../../../../../main/utils/nodeServer/server/ai/video/kling/getTask';
import { useVeoGenerate, useVeoGetTask } from '../../../../apis/ai/video/veo';
import type { VeoGenerateRequest } from '../../../../../../main/utils/nodeServer/server/ai/video/veo/generate';
import type { VeoGetTaskRequest } from '../../../../../../main/utils/nodeServer/server/ai/video/veo/getTask';
import {
  useSeedanceGenerate,
  useSeedanceGetTask,
} from '../../../../apis/ai/video/seedance';
import type { SeedanceGenerateRequest } from '../../../../../../main/utils/nodeServer/server/ai/video/seedance/generate';
import type { SeedanceGetTaskRequest } from '../../../../../../main/utils/nodeServer/server/ai/video/seedance/getTask';
import type { AIMediaVideoSession } from './storage/useVideoStorage';
import {
  useAIMediaVideoMessageCreate,
  useAIMediaVideoMessageDel,
  useAIMediaVideoMessageList,
  useAIMediaVideoTaskCreate,
  useAIMediaVideoTaskDel,
  useAIMediaVideoTaskList,
} from '../../../../apis/ai/media/video';
import type {
  AIMediaConversationModel,
  AIMediaMessageModel,
  AIMediaTaskModel,
} from '../../../../apis/ai/media/video';
import {
  buildAIMediaModelConfigStorageKey,
  isMatchingAIMediaModelConfigValue,
  normalizeModelId,
} from '../consts/modelConfigs';

type UseVideoChatOptions = {
  session: AIMediaVideoSession;
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null;

const isVideoProviderKey = (value: unknown): value is VideoProviderKey =>
  value === 'sora' ||
  value === 'kling' ||
  value === 'veo' ||
  value === 'seedance';

const parseAssistantContent = (value: string) => {
  try {
    const parsed: unknown = JSON.parse(value);
    if (!isRecord(parsed)) return undefined;
    const type = parsed.type;
    if (type === 'task' && typeof parsed.taskId === 'string') {
      return { type: 'task', taskId: parsed.taskId } as const;
    }
    if (type === 'text' && typeof parsed.text === 'string') {
      return { type: 'text', text: parsed.text } as const;
    }
    return undefined;
  } catch {
    return undefined;
  }
};

const toAIMediaMessage = (m: AIMediaMessageModel): AIMediaMessage => {
  const createTime = m.createTime ?? Date.now();
  if (m.role === 'user') {
    return {
      key: m.messageKey,
      role: 'user',
      content: m.content,
      createTime,
    };
  }

  const parsed = parseAssistantContent(m.content);
  return {
    key: m.messageKey,
    role: 'assistant',
    content: parsed ?? { type: 'text', text: m.content },
    createTime,
  };
};

type TaskDbInfo = {
  dbId: number;
  task: AIMediaTask;
  updateTime: number;
};

type UpdateTaskOptions = {
  persist?: boolean;
};

const toTaskDbInfo = (t: AIMediaTaskModel): TaskDbInfo | undefined => {
  const updateTime = t.updateTime ?? t.createTime ?? Date.now();

  try {
    const parsed: unknown = JSON.parse(t.task);
    if (!isRecord(parsed)) return undefined;
    if (parsed.kind !== 'video') return undefined;
    if (typeof parsed.id !== 'string') return undefined;
    if (!isVideoProviderKey(parsed.provider)) return undefined;
    if (typeof parsed.prompt !== 'string') return undefined;
    if (typeof parsed.status !== 'string') return undefined;
    if (typeof parsed.createTime !== 'number') return undefined;

    return {
      dbId: t.id,
      updateTime,
      task: parsed as AIMediaTask,
    };
  } catch {
    return undefined;
  }
};

export const useVideoChat = (options: UseVideoChatOptions) => {
  const { session } = options;
  const { selectedModelId } = useAIMediaModelContext();

  const [provider, setProvider] = useState<VideoProviderKey>('kling');
  const [inputValue, setInputValue] = useState<string>('');
  const [messages, setMessages] = useState<AIMediaMessage[]>([]);
  const [tasks, setTasks] = useState<Record<string, AIMediaTask>>({});

  const messagesRef = useRef<AIMediaMessage[]>([]);
  useEffect(() => {
    messagesRef.current = messages;
  }, [messages]);

  const tasksRef = useRef<Record<string, AIMediaTask>>({});
  useEffect(() => {
    tasksRef.current = tasks;
  }, [tasks]);

  const cancelsRef = useRef<Record<string, () => void>>({});
  const messageDbIdRef = useRef<Record<string, number>>({});
  const taskDbIdRef = useRef<Record<string, number>>({});
  const taskPersistTimerRef = useRef<Record<string, number>>({});
  const conversationPersistTimerRef = useRef<number | undefined>(undefined);
  const providerRef = useRef<VideoProviderKey>('kling');
  const inputValueRef = useRef<string>('');

  const [, soraGenerate] = useSoraGenerate();
  const [, klingText2Video] = useKlingText2Video();
  const [, klingImage2Video] = useKlingImage2Video();
  const [, klingGetTask] = useKlingGetTask();
  const [, veoGenerate] = useVeoGenerate();
  const [, veoGetTask] = useVeoGetTask();
  const [, seedanceGenerate] = useSeedanceGenerate();
  const [, seedanceGetTask] = useSeedanceGetTask();

  const [, createMessageReq] = useAIMediaVideoMessageCreate({
    main_id: 0,
    messageKey: '',
    role: '',
    content: '',
  });
  const [, deleteMessageReq] = useAIMediaVideoMessageDel({ id: 0 });
  const [, listMessagesReq] = useAIMediaVideoMessageList({
    main_id: 0,
    page: 1,
    pageSize: 1000,
  });

  const [, createTaskReq] = useAIMediaVideoTaskCreate({
    main_id: 0,
    taskId: '',
    kind: '',
    provider: '',
    status: '',
    prompt: '',
    task: '',
  });
  const [, deleteTaskReq] = useAIMediaVideoTaskDel({ id: 0 });
  const [, listTasksReq] = useAIMediaVideoTaskList({ main_id: 0 });

  const loadConversation = useCallback(
    async (active?: AIMediaConversationModel) => {
      Object.values(cancelsRef.current).forEach((c) => c());
      cancelsRef.current = {};
      messageDbIdRef.current = {};
      taskDbIdRef.current = {};

      if (conversationPersistTimerRef.current) {
        window.clearTimeout(conversationPersistTimerRef.current);
        conversationPersistTimerRef.current = undefined;
      }

      Object.values(taskPersistTimerRef.current).forEach((t) => {
        window.clearTimeout(t);
      });
      taskPersistTimerRef.current = {};

      if (!active) {
        providerRef.current = 'kling';
        inputValueRef.current = '';
        setProvider('kling');
        setInputValue('');
        setMessages([]);
        setTasks({});
        return;
      }

      const nextProvider = isVideoProviderKey(active.provider)
        ? active.provider
        : 'kling';
      const nextInputValue = '';
      providerRef.current = nextProvider;
      inputValueRef.current = nextInputValue;
      setProvider(nextProvider);
      setInputValue(nextInputValue);

      try {
        const { data: serverMessages } = await listMessagesReq({
          data: { main_id: active.id, page: 1, pageSize: 1000 },
        });

        messageDbIdRef.current = {};
        const nextMessages = serverMessages.map((m) => {
          messageDbIdRef.current[m.messageKey] = m.id;
          return toAIMediaMessage(m);
        });
        setMessages(nextMessages);
      } catch {
        message.error('加载消息失败');
      }

      try {
        const { data: serverTasks } = await listTasksReq({
          data: { main_id: active.id },
        });

        const map: Record<string, TaskDbInfo> = {};
        serverTasks.forEach((t) => {
          const info = toTaskDbInfo(t);
          if (!info) return;
          const prev = map[info.task.id];
          if (!prev || prev.updateTime < info.updateTime) {
            map[info.task.id] = info;
          }
        });

        taskDbIdRef.current = {};
        const nextTasks: Record<string, AIMediaTask> = {};
        Object.entries(map).forEach(([taskId, info]) => {
          taskDbIdRef.current[taskId] = info.dbId;
          nextTasks[taskId] = info.task;
        });
        setTasks(nextTasks);
      } catch {
        message.error('加载任务失败');
      }
    },
    [listMessagesReq, listTasksReq],
  );

  const schedulePersistConversation = useCallback(
    (nextProvider: VideoProviderKey, nextInputValue: string) => {
      const active = session.activeConversation;
      if (!active) return;

      providerRef.current = nextProvider;
      inputValueRef.current = nextInputValue;

      if (conversationPersistTimerRef.current) {
        window.clearTimeout(conversationPersistTimerRef.current);
      }
      conversationPersistTimerRef.current = window.setTimeout(() => {
        void session.updateConversation({
          id: active.id,
          provider: providerRef.current,
          inputValue: inputValueRef.current,
        });
      }, 400);
    },
    [session],
  );

  const handleSetProvider = useCallback(
    (value: VideoProviderKey) => {
      setProvider(value);
      schedulePersistConversation(value, inputValueRef.current);
    },
    [schedulePersistConversation],
  );

  const handleSetInputValue = useCallback(
    (value: string | ((prev: string) => string)) => {
      setInputValue((prev) => {
        const next = typeof value === 'function' ? value(prev) : value;
        schedulePersistConversation(providerRef.current, next);
        return next;
      });
    },
    [schedulePersistConversation],
  );

  const persistTask = useCallback(
    async (taskId: string) => {
      const active = session.activeConversation;
      if (!active) return;
      const task = tasksRef.current[taskId];
      if (!task) return;

      try {
        const { data } = await createTaskReq({
          data: {
            main_id: active.id,
            taskId,
            kind: task.kind,
            provider: task.provider,
            status: task.status,
            prompt: task.prompt,
            task: JSON.stringify(task),
            errorMessage: task.errorMessage ?? null,
          },
        });
        taskDbIdRef.current[taskId] = data.id;
      } catch {
        return;
      }
    },
    [createTaskReq, session],
  );

  const schedulePersistTask = useCallback(
    (taskId: string) => {
      const current = taskPersistTimerRef.current[taskId];
      if (current) window.clearTimeout(current);
      taskPersistTimerRef.current[taskId] = window.setTimeout(() => {
        void persistTask(taskId);
      }, 500);
    },
    [persistTask],
  );

  const updateTask = useCallback(
    (
      taskId: string,
      updater: (prev: AIMediaTask) => AIMediaTask,
      options?: UpdateTaskOptions,
    ) => {
      setTasks((prev) => {
        const current = prev[taskId];
        if (!current) return prev;
        const next = updater(current);
        return { ...prev, [taskId]: next };
      });
      if (options?.persist !== false) schedulePersistTask(taskId);
    },
    [schedulePersistTask],
  );

  const appendMessage = useCallback(
    (msg: AIMediaMessage) => setMessages((prev) => [...prev, msg]),
    [],
  );

  const pruneByMessages = useCallback((nextMessages: AIMediaMessage[]) => {
    const keep = new Set<string>();
    nextMessages.forEach((m) => {
      if (m.role !== 'assistant') return;
      if (m.content.type !== 'task') return;
      keep.add(m.content.taskId);
    });

    Object.entries(cancelsRef.current).forEach(([taskId, cancel]) => {
      if (keep.has(taskId)) return;
      cancel();
      delete cancelsRef.current[taskId];
    });

    setTasks((prev) => {
      const next: Record<string, AIMediaTask> = {};
      keep.forEach((id) => {
        const t = prev[id];
        if (t) next[id] = t;
      });
      return next;
    });
  }, []);

  const normalizedVideoModelId = useMemo(
    () => normalizeModelId(selectedModelId.video),
    [selectedModelId.video],
  );

  const videoConfigStorageKey = useMemo(
    () =>
      buildAIMediaModelConfigStorageKey({
        kind: 'video',
        provider,
        modelId: normalizedVideoModelId,
      }),
    [normalizedVideoModelId, provider],
  );

  const [storedVideoConfig] = useLatestStorageValue<unknown>(
    videoConfigStorageKey,
    undefined,
  );

  const videoConfig = useMemo(() => {
    if (!storedVideoConfig) return undefined;
    if (
      isMatchingAIMediaModelConfigValue(storedVideoConfig, {
        kind: 'video',
        provider,
        modelId: normalizedVideoModelId,
      })
    ) {
      const config = storedVideoConfig.config;
      if (config && typeof config === 'object') {
        return config as Record<string, unknown>;
      }
      return undefined;
    }
    return undefined;
  }, [normalizedVideoModelId, provider, storedVideoConfig]);

  const providerHandlers = useMemo(() => {
    type ProviderHandler = {
      create: (
        text: string,
        extra?: { imagePaths?: string[] },
      ) => Promise<{ request: unknown; createResp: unknown }>;
      getTask?: (taskId: string) => Promise<unknown>;
      resolveRemoteTaskId?: (
        createResp: unknown,
        text: string,
      ) => string | undefined;
    };

    const handlers: Record<VideoProviderKey, ProviderHandler> = {
      sora: {
        create: async (text) => {
          const model = selectedModelId.video || 'sora-2';
          const configSeconds =
            videoConfig &&
            isRecord(videoConfig) &&
            typeof videoConfig.seconds === 'string'
              ? videoConfig.seconds
              : undefined;
          const configSize =
            videoConfig &&
            isRecord(videoConfig) &&
            typeof videoConfig.size === 'string'
              ? videoConfig.size
              : undefined;
          const req: SoraGenerateRequest = {
            prompt: text,
            options: {
              model,
              seconds: configSeconds ?? '10',
              size: configSize ?? '1280x720',
            },
          };
          const createResp = (await soraGenerate({ data: req })).data;
          return { request: req, createResp };
        },
      },
      kling: {
        create: async (text, extra) => {
          const model_name = selectedModelId.video;
          if (extra?.imagePaths?.length) {
            const baseReq: KlingImage2VideoRequest = model_name
              ? { prompt: text, model_name, imagePaths: extra.imagePaths }
              : { prompt: text, imagePaths: extra.imagePaths };
            const req =
              videoConfig && isRecord(videoConfig)
                ? ({ ...baseReq, ...videoConfig } as KlingImage2VideoRequest)
                : baseReq;
            const createResp = (await klingImage2Video({ data: req })).data;
            return { request: req, createResp };
          }

          const baseReq: KlingText2VideoRequest = model_name
            ? { prompt: text, model_name }
            : { prompt: text };
          const req =
            videoConfig && isRecord(videoConfig)
              ? ({ ...baseReq, ...videoConfig } as KlingText2VideoRequest)
              : baseReq;
          const createResp = (await klingText2Video({ data: req })).data;
          return { request: req, createResp };
        },
        getTask: async (taskId) => {
          const req: KlingGetTaskRequest = { taskId };
          return (await klingGetTask({ data: req })).data;
        },
        resolveRemoteTaskId: (createResp) => extractTaskId(createResp),
      },
      veo: {
        create: async (text, extra) => {
          const model = selectedModelId.video || 'veo3.1';
          const configSeconds =
            videoConfig &&
            isRecord(videoConfig) &&
            typeof videoConfig.seconds === 'string'
              ? videoConfig.seconds
              : undefined;
          const configSize =
            videoConfig &&
            isRecord(videoConfig) &&
            typeof videoConfig.size === 'string'
              ? videoConfig.size
              : undefined;
          const configWatermark =
            videoConfig &&
            isRecord(videoConfig) &&
            typeof videoConfig.watermark === 'boolean'
              ? videoConfig.watermark
              : undefined;
          const req: VeoGenerateRequest = {
            model,
            prompt: text,
            seconds: configSeconds ?? '8',
            size: configSize ?? '1280x720',
            watermark: configWatermark ?? false,
            imagePaths: extra?.imagePaths,
          };
          const createResp = (await veoGenerate({ data: req })).data;
          return { request: req, createResp };
        },
        getTask: async (taskId) => {
          const req: VeoGetTaskRequest = { taskId };
          return (await veoGetTask({ data: req })).data;
        },
        resolveRemoteTaskId: (createResp) => extractTaskId(createResp),
      },
      seedance: {
        create: async (text) => {
          const model =
            selectedModelId.video || 'doubao-seedance-1-5-pro_1080p';
          const configSeconds =
            videoConfig &&
            isRecord(videoConfig) &&
            typeof videoConfig.seconds === 'number'
              ? videoConfig.seconds
              : undefined;
          const configSize =
            videoConfig &&
            isRecord(videoConfig) &&
            typeof videoConfig.size === 'string'
              ? videoConfig.size
              : undefined;
          const req: SeedanceGenerateRequest = {
            model,
            prompt: text,
            seconds: configSeconds ?? 4,
            ...(configSize ? { size: configSize } : {}),
          };
          const createResp = (await seedanceGenerate({ data: req })).data;
          return { request: req, createResp };
        },
        getTask: async (taskId) => {
          const req: SeedanceGetTaskRequest = { taskId };
          return (await seedanceGetTask({ data: req })).data;
        },
        resolveRemoteTaskId: (createResp) => extractTaskId(createResp),
      },
    };

    return handlers;
  }, [
    klingGetTask,
    klingImage2Video,
    klingText2Video,
    seedanceGenerate,
    seedanceGetTask,
    selectedModelId.video,
    videoConfig,
    soraGenerate,
    veoGenerate,
    veoGetTask,
  ]);

  const createTaskAndRun = useCallback(
    async (
      text: string,
      options?: { appendUser?: boolean; imagePaths?: string[] },
    ) => {
      const now = Date.now();
      const appendUser = options?.appendUser !== false;
      const imagePaths = options?.imagePaths;
      const nextTitle = (text.slice(0, 15) || '新对话').trim() || '新对话';
      const activeConversation = await session.ensureConversation({
        name: text.slice(0, 15) || '新对话',
        provider,
        inputValue,
      });
      if (!activeConversation) return;

      const mainId = activeConversation.id;
      const hasUserMessage = messagesRef.current.some((m) => m.role === 'user');
      const currentName = activeConversation.name?.trim() ?? '';
      const shouldSetTitle =
        !hasUserMessage && (currentName === '' || currentName === '新对话');
      if (shouldSetTitle && currentName !== nextTitle) {
        void session.updateConversation({ id: mainId, name: nextTitle });
      }
      if (appendUser) {
        const userKey = createId();
        try {
          const { data } = await createMessageReq({
            data: {
              main_id: mainId,
              messageKey: userKey,
              role: 'user',
              content: text,
            },
          });
          messageDbIdRef.current[userKey] = data.id;
          appendMessage({
            key: userKey,
            role: 'user',
            content: text,
            createTime: now,
          });
        } catch {
          message.error('创建消息失败');
          return;
        }
      }

      const taskId = createId();
      const initialTask: AIMediaTask = {
        id: taskId,
        kind: 'video',
        provider,
        prompt: text,
        request: imagePaths?.length ? { imagePaths } : {},
        createResponse: {},
        status: 'running',
        videoUrl: undefined,
        createTime: now,
      };

      setTasks((prev) => ({ ...prev, [taskId]: initialTask }));

      const assistantMessageKey = `assistant-${taskId}`;
      try {
        const { data: msgData } = await createMessageReq({
          data: {
            main_id: mainId,
            messageKey: assistantMessageKey,
            role: 'assistant',
            content: JSON.stringify({ type: 'task', taskId }),
          },
        });
        messageDbIdRef.current[assistantMessageKey] = msgData.id;
        appendMessage({
          key: assistantMessageKey,
          role: 'assistant',
          content: { type: 'task', taskId },
          createTime: now + 1,
        });
      } catch {
        message.error('创建消息失败');
        return;
      }

      try {
        const { data: taskData } = await createTaskReq({
          data: {
            main_id: mainId,
            taskId,
            kind: initialTask.kind,
            provider: initialTask.provider,
            status: initialTask.status,
            prompt: initialTask.prompt,
            task: JSON.stringify(initialTask),
            errorMessage: null,
          },
        });
        taskDbIdRef.current[taskId] = taskData.id;
      } catch {
        message.error('创建任务失败');
      }

      try {
        const handler = providerHandlers[provider];
        const { request, createResp } = await handler.create(text, {
          imagePaths,
        });
        updateTask(taskId, (prev) => ({ ...prev, request }));
        updateTask(taskId, (prev) => ({ ...prev, createResponse: createResp }));

        const assets = extractAssets(createResp);
        if (assets.videoUrl) {
          updateTask(taskId, (prev) => ({
            ...prev,
            status: 'success',
            videoUrl: assets.videoUrl,
          }));
          return;
        }

        const remoteTaskId =
          handler.resolveRemoteTaskId?.(createResp, text) ??
          extractTaskId(createResp);
        if (!remoteTaskId) {
          updateTask(taskId, (prev) => ({
            ...prev,
            status: 'error',
            errorMessage: '未返回任务ID，无法查询生成状态',
          }));
          return;
        }

        if (!handler.getTask) {
          updateTask(taskId, (prev) => ({
            ...prev,
            status: 'error',
            errorMessage: '当前供应商未接入任务查询接口，无法轮询获取结果',
          }));
          return;
        }

        cancelsRef.current[taskId]?.();
        cancelsRef.current[taskId] = startPolling({
          remoteTaskId,
          poll: handler.getTask,
          onUpdate: (data) =>
            updateTask(
              taskId,
              (prev) => ({ ...prev, lastTaskResponse: data }),
              { persist: false },
            ),
          onSuccess: (data) => {
            const nextAssets = extractAssets(data);
            if (nextAssets.videoUrl) {
              updateTask(taskId, (prev) => ({
                ...prev,
                status: 'success',
                videoUrl: nextAssets.videoUrl,
              }));
              return;
            }
            updateTask(taskId, (prev) => ({
              ...prev,
              status: 'error',
              errorMessage: '轮询结束但未返回视频地址',
            }));
          },
          onError: (err) =>
            updateTask(taskId, (prev) => ({
              ...prev,
              status: 'error',
              errorMessage: toErrorMessage(err),
            })),
          onFinally: () => delete cancelsRef.current[taskId],
          successStatusText: 'SUCCESS',
          successProgressText: '100%',
          maxAttempts: 60,
        });
      } catch (e) {
        const errorMessage = toErrorMessage(e);
        updateTask(taskId, (prev) => ({
          ...prev,
          status: 'error',
          errorMessage,
        }));
        message.error(
          errorMessage ? `创建任务失败：${errorMessage}` : '创建任务失败',
        );
      }
    },
    [
      appendMessage,
      createMessageReq,
      createTaskReq,
      inputValue,
      provider,
      providerHandlers,
      session,
      updateTask,
    ],
  );

  const handleSend = useCallback(
    async (text: string, extra?: { imagePaths?: string[] }) => {
      await createTaskAndRun(text, {
        appendUser: true,
        imagePaths: extra?.imagePaths,
      });
    },
    [createTaskAndRun],
  );

  const handleDeleteMessage = useCallback(
    async (messageKey: string) => {
      const currentMessages = messagesRef.current;
      const index = currentMessages.findIndex((m) => m.key === messageKey);
      if (index === -1) return;
      const nextMessages = currentMessages.slice(0, index);
      const deletedMessages = currentMessages.slice(index);

      const keepTaskIds = new Set<string>();
      nextMessages.forEach((m) => {
        if (m.role !== 'assistant') return;
        if (m.content.type !== 'task') return;
        keepTaskIds.add(m.content.taskId);
      });

      const removedTaskIds = Object.keys(tasksRef.current).filter(
        (id) => !keepTaskIds.has(id),
      );

      setMessages(nextMessages);
      pruneByMessages(nextMessages);

      await Promise.all(
        deletedMessages.map(async (m) => {
          const dbId = messageDbIdRef.current[m.key];
          if (!dbId) return;
          try {
            await deleteMessageReq({ data: { id: dbId } });
            delete messageDbIdRef.current[m.key];
          } catch {
            return;
          }
        }),
      );

      await Promise.all(
        removedTaskIds.map(async (taskId) => {
          const dbId = taskDbIdRef.current[taskId];
          if (!dbId) return;
          try {
            await deleteTaskReq({ data: { id: dbId } });
            delete taskDbIdRef.current[taskId];
          } catch {
            return;
          }
        }),
      );
    },
    [deleteMessageReq, deleteTaskReq, pruneByMessages],
  );

  const handleRegenerate = useCallback(
    async (messageKey: string) => {
      const currentMessages = messagesRef.current;
      const index = currentMessages.findIndex((m) => m.key === messageKey);
      if (index === -1) return;

      let targetUserIndex = -1;
      const current = currentMessages[index];
      if (current.role === 'user') {
        targetUserIndex = index;
      } else {
        for (let i = index - 1; i >= 0; i--) {
          if (currentMessages[i].role === 'user') {
            targetUserIndex = i;
            break;
          }
        }
      }

      if (targetUserIndex === -1) {
        message.warning('找不到对应的用户消息，无法重新生成');
        return;
      }

      const target = currentMessages[targetUserIndex];
      if (target.role !== 'user') {
        message.warning('找不到对应的用户消息，无法重新生成');
        return;
      }
      const prompt = target.content;
      const nextMessages = currentMessages.slice(0, targetUserIndex + 1);

      const deletedMessages = currentMessages.slice(targetUserIndex + 1);
      const keepTaskIds = new Set<string>();
      nextMessages.forEach((m) => {
        if (m.role !== 'assistant') return;
        if (m.content.type !== 'task') return;
        keepTaskIds.add(m.content.taskId);
      });

      const removedTaskIds = Object.keys(tasksRef.current).filter(
        (id) => !keepTaskIds.has(id),
      );

      await Promise.all(
        deletedMessages.map(async (m) => {
          const dbId = messageDbIdRef.current[m.key];
          if (!dbId) return;
          try {
            await deleteMessageReq({ data: { id: dbId } });
            delete messageDbIdRef.current[m.key];
          } catch {
            return;
          }
        }),
      );

      await Promise.all(
        removedTaskIds.map(async (taskId) => {
          const dbId = taskDbIdRef.current[taskId];
          if (!dbId) return;
          try {
            await deleteTaskReq({ data: { id: dbId } });
            delete taskDbIdRef.current[taskId];
          } catch {
            return;
          }
        }),
      );

      setMessages(nextMessages);
      pruneByMessages(nextMessages);
      await createTaskAndRun(prompt, { appendUser: false });
    },
    [createTaskAndRun, deleteMessageReq, deleteTaskReq, pruneByMessages],
  );

  const handleRetryPolling = useCallback(
    (taskId: string) => {
      const task = tasksRef.current[taskId];
      if (!task || task.kind !== 'video') return;

      const handler = providerHandlers[task.provider];
      if (!handler?.getTask) {
        updateTask(taskId, (prev) => ({
          ...prev,
          status: 'error',
          errorMessage: '当前供应商未接入任务查询接口，无法轮询获取结果',
        }));
        return;
      }

      const remoteTaskId =
        handler.resolveRemoteTaskId?.(task.createResponse, task.prompt) ??
        extractTaskId(task.createResponse) ??
        extractTaskId(task.lastTaskResponse);

      if (!remoteTaskId) {
        updateTask(taskId, (prev) => ({
          ...prev,
          status: 'error',
          errorMessage: '未找到任务ID，无法再次轮询',
        }));
        return;
      }

      updateTask(taskId, (prev) => ({
        ...prev,
        status: 'running',
        errorMessage: undefined,
      }));

      cancelsRef.current[taskId]?.();
      cancelsRef.current[taskId] = startPolling({
        remoteTaskId,
        poll: handler.getTask,
        onUpdate: (data) =>
          updateTask(taskId, (prev) => ({ ...prev, lastTaskResponse: data }), {
            persist: false,
          }),
        onSuccess: (data) => {
          const nextAssets = extractAssets(data);
          if (nextAssets.videoUrl) {
            updateTask(taskId, (prev) => ({
              ...prev,
              status: 'success',
              videoUrl: nextAssets.videoUrl,
            }));
            return;
          }
          updateTask(taskId, (prev) => ({
            ...prev,
            status: 'error',
            errorMessage: '轮询结束但未返回视频地址',
          }));
        },
        onError: (err) =>
          updateTask(taskId, (prev) => ({
            ...prev,
            status: 'error',
            errorMessage: toErrorMessage(err),
          })),
        onFinally: () => delete cancelsRef.current[taskId],
        successStatusText: 'SUCCESS',
        successProgressText: '100%',
        maxAttempts: 60,
      });
    },
    [providerHandlers, updateTask],
  );

  // info 自动恢复运行中的任务轮询，避免关闭页面/切换会话后任务一直停留在 running
  useEffect(() => {
    const active = session.activeConversation;
    if (!active) return;

    Object.values(tasks).forEach((t) => {
      if (t.kind !== 'video') return;
      if (t.status !== 'running') return;
      if (cancelsRef.current[t.id]) return;
      handleRetryPolling(t.id);
    });
  }, [handleRetryPolling, session.activeConversation, tasks]);

  const handleAbort = useCallback(() => {
    Object.values(cancelsRef.current).forEach((c) => c());
    cancelsRef.current = {};
    Object.keys(tasksRef.current).forEach((taskId) => {
      const t = tasksRef.current[taskId];
      if (t?.kind === 'video' && t.status === 'running') {
        updateTask(taskId, (prev) => ({
          ...prev,
          status: 'error',
          errorMessage: '已取消',
        }));
      }
    });
  }, [updateTask]);

  useEffect(() => {
    return () => {
      Object.values(cancelsRef.current).forEach((c) => c());
      cancelsRef.current = {};

      Object.values(taskPersistTimerRef.current).forEach((t) => {
        window.clearTimeout(t);
      });
      taskPersistTimerRef.current = {};
    };
  }, []);

  const isLoading = useMemo(() => {
    return Object.values(tasks).some(
      (t) => t.kind === 'video' && t.status === 'running',
    );
  }, [tasks]);

  return [
    {
      provider,
      inputValue,
      messages,
      tasks,
      loading: isLoading,
    },
    {
      setProvider: handleSetProvider,
      setInputValue: handleSetInputValue,
      loadConversation,
      send: handleSend,
      abort: handleAbort,
      retryPolling: handleRetryPolling,
      regenerate: handleRegenerate,
      deleteMessage: handleDeleteMessage,
    },
  ] as const;
};
