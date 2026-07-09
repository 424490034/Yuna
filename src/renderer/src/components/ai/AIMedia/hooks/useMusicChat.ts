import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { message } from 'antd';
import type { AIMediaMessage, AIMediaTask, MusicProviderKey } from '../types';
import { extractAssets, extractTaskId, toErrorMessage } from '../utils/extract';
import { createId } from '../utils/id';
import { startPolling } from '../utils/polling';
import { Storage } from '../../../../utils/storage';
import {
  useSunoGenerateMusic,
  useSunoGetTask,
} from '../../../../apis/ai/music/suno';
import type { SunoGenerateMusicRequest } from '../../../../../../main/utils/nodeServer/server/ai/music/suno/generateMusic';
import type { SunoGetTaskRequest } from '../../../../../../main/utils/nodeServer/server/ai/music/suno/getTask';
import type { AIMediaMusicSession } from './storage/useMusicStorage';
import {
  useAIMediaMusicMessageCreate,
  useAIMediaMusicMessageDel,
  useAIMediaMusicMessageList,
  useAIMediaMusicTaskCreate,
  useAIMediaMusicTaskDel,
  useAIMediaMusicTaskList,
} from '../../../../apis/ai/media/music';
import type {
  AIMediaConversationModel,
  AIMediaMessageModel,
  AIMediaTaskModel,
} from '../../../../apis/ai/media/music';
import { useAIMediaModelContext } from '../providers/aiModel';

type UseMusicChatOptions = {
  session: AIMediaMusicSession;
};

const MUSIC_ENHANCED_TAGS_STORAGE_KEY = 'ai-media:music:enhanced-tags';

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null;

const isMusicProviderKey = (value: unknown): value is MusicProviderKey =>
  value === 'suno';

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

const toTaskDbInfo = (t: AIMediaTaskModel): TaskDbInfo | undefined => {
  const updateTime = t.updateTime ?? t.createTime ?? Date.now();

  try {
    const parsed: unknown = JSON.parse(t.task);
    if (!isRecord(parsed)) return undefined;
    if (parsed.kind !== 'music') return undefined;
    if (typeof parsed.id !== 'string') return undefined;
    if (!isMusicProviderKey(parsed.provider)) return undefined;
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

export const useMusicChat = (options: UseMusicChatOptions) => {
  const { session } = options;

  const { selectedModelId } = useAIMediaModelContext();

  const [provider, setProvider] = useState<MusicProviderKey>('suno');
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
  const providerRef = useRef<MusicProviderKey>('suno');
  const inputValueRef = useRef<string>('');

  const [, sunoGenerateMusic] = useSunoGenerateMusic();
  const [, sunoGetTask] = useSunoGetTask();

  const [, createMessageReq] = useAIMediaMusicMessageCreate({
    main_id: 0,
    messageKey: '',
    role: '',
    content: '',
  });
  const [, deleteMessageReq] = useAIMediaMusicMessageDel({ id: 0 });
  const [, listMessagesReq] = useAIMediaMusicMessageList({
    main_id: 0,
    page: 1,
    pageSize: 1000,
  });

  const [, createTaskReq] = useAIMediaMusicTaskCreate({
    main_id: 0,
    taskId: '',
    kind: '',
    provider: '',
    status: '',
    prompt: '',
    task: '',
  });
  const [, deleteTaskReq] = useAIMediaMusicTaskDel({ id: 0 });
  const [, listTasksReq] = useAIMediaMusicTaskList({ main_id: 0 });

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
        providerRef.current = 'suno';
        inputValueRef.current = '';
        setProvider('suno');
        setInputValue('');
        setMessages([]);
        setTasks({});
        return;
      }

      const nextProvider = isMusicProviderKey(active.provider)
        ? active.provider
        : 'suno';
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
    (nextProvider: MusicProviderKey, nextInputValue: string) => {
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
    (value: MusicProviderKey) => {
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
    (taskId: string, updater: (prev: AIMediaTask) => AIMediaTask) => {
      setTasks((prev) => {
        const current = prev[taskId];
        if (!current) return prev;
        const next = updater(current);
        return { ...prev, [taskId]: next };
      });
      schedulePersistTask(taskId);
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

  const createTaskAndRun = useCallback(
    async (
      text: string,
      options?: { appendUser?: boolean; lyrics?: string },
    ) => {
      const now = Date.now();
      const appendUser = options?.appendUser !== false;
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
        kind: 'music',
        provider,
        prompt: text,
        request: {},
        createResponse: {},
        status: 'running',
        audios: [],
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
        const cachedTags = Storage.get<string>(
          MUSIC_ENHANCED_TAGS_STORAGE_KEY,
          '',
        ).trim();
        const lyrics = options?.lyrics?.trim() || '';
        const mv = selectedModelId.music || 'chirp-v4';
        const req: SunoGenerateMusicRequest = {
          // info 这里的prompt是歌词
          prompt: lyrics,
          mv,
          tags: cachedTags,
          title: '',
          gpt_description_prompt: text,
        };
        updateTask(taskId, (prev) => ({ ...prev, request: req }));

        const createResp = (await sunoGenerateMusic({ data: req })).data;
        updateTask(taskId, (prev) => ({ ...prev, createResponse: createResp }));

        const createAssets = extractAssets(createResp);
        if (createAssets.audioUrls && createAssets.audioUrls.length > 0) {
          updateTask(taskId, (prev) => ({
            ...prev,
            status: 'success',
            audios: createAssets.audioUrls || [],
          }));
          return;
        }

        const remoteTaskId = extractTaskId(createResp);
        if (!remoteTaskId) {
          updateTask(taskId, (prev) => ({
            ...prev,
            status: 'error',
            errorMessage: '未返回任务ID，无法查询生成状态',
          }));
          return;
        }

        cancelsRef.current[taskId]?.();
        cancelsRef.current[taskId] = startPolling({
          remoteTaskId,
          poll: async (id) => {
            const req2: SunoGetTaskRequest = { taskId: id };
            return (await sunoGetTask({ data: req2 })).data;
          },
          onUpdate: (data) =>
            updateTask(taskId, (prev) => ({ ...prev, lastTaskResponse: data })),
          onSuccess: (data) => {
            const nextAssets = extractAssets(data);
            if (nextAssets.audioUrls && nextAssets.audioUrls.length > 0) {
              updateTask(taskId, (prev) => ({
                ...prev,
                status: 'success',
                audios: nextAssets.audioUrls || [],
              }));
              return;
            }
            updateTask(taskId, (prev) => ({
              ...prev,
              status: 'error',
              errorMessage: '轮询结束但未返回音频地址',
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
        message.error(errorMessage ? `创建任务失败：${errorMessage}` : '创建任务失败');
      }
    },
    [
      appendMessage,
      createMessageReq,
      createTaskReq,
      inputValue,
      provider,
      selectedModelId.music,
      session,
      sunoGenerateMusic,
      sunoGetTask,
      updateTask,
    ],
  );

  const handleSend = useCallback(
    async (text: string, lyrics?: string) => {
      await createTaskAndRun(text, { appendUser: true, lyrics });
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
      if (!task || task.kind !== 'music') return;

      const remoteTaskId =
        extractTaskId(task.createResponse) ||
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
        poll: async (id) => {
          const req2: SunoGetTaskRequest = { taskId: id };
          return (await sunoGetTask({ data: req2 })).data;
        },
        onUpdate: (data) =>
          updateTask(taskId, (prev) => ({ ...prev, lastTaskResponse: data })),
        onSuccess: (data) => {
          const nextAssets = extractAssets(data);
          if (nextAssets.audioUrls && nextAssets.audioUrls.length > 0) {
            updateTask(taskId, (prev) => ({
              ...prev,
              status: 'success',
              audios: nextAssets.audioUrls || [],
            }));
            return;
          }
          updateTask(taskId, (prev) => ({
            ...prev,
            status: 'error',
            errorMessage: '轮询结束但未返回音频地址',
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
    [sunoGetTask, updateTask],
  );

  // info 自动恢复运行中的任务轮询，避免关闭页面/切换会话后任务一直停留在 running
  useEffect(() => {
    const active = session.activeConversation;
    if (!active) return;

    Object.values(tasks).forEach((t) => {
      if (t.kind !== 'music') return;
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
      if (t?.kind === 'music' && t.status === 'running') {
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
      (t) => t.kind === 'music' && t.status === 'running',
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
