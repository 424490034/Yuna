import { message } from 'antd';
import { useCallback, useMemo, useRef, useState } from 'react';
import type { SidebarConversationItem } from '../../components/MediaSidebar';
import { createId } from '../../utils/id';
import {
  useAIMediaMusicActiveKeyGet,
  useAIMediaMusicActiveKeySet,
  useAIMediaMusicConversationCreate,
  useAIMediaMusicConversationDel,
  useAIMediaMusicConversationEdit,
  useAIMediaMusicConversationList,
} from '../../../../../apis/ai/media/music';
import type { AIMediaConversationModel } from '../../../../../../../main/utils/nodeServer/types/ai/media';

type SidebarState = {
  conversations: SidebarConversationItem[];
  activeKey: string;
  onActiveChange: (key: string) => void;
  onAddConversation: () => void;
  onDeleteConversation: (key: string) => void;
  onRenameConversation: (key: string, newName: string) => void;
};

export type AIMediaMusicSession = {
  init: () => Promise<AIMediaConversationModel | undefined>;
  activeKey: string;
  activeConversation: AIMediaConversationModel | undefined;
  getConversationByKey: (key: string) => AIMediaConversationModel | undefined;
  createConversation: (input?: {
    name?: string;
    provider?: string | null;
    inputValue?: string | null;
  }) => Promise<AIMediaConversationModel | undefined>;
  ensureConversation: (input?: {
    name?: string;
    provider?: string | null;
    inputValue?: string | null;
  }) => Promise<AIMediaConversationModel | undefined>;
  updateConversation: (data: {
    id: number;
    name?: string | null;
    provider?: string | null;
    inputValue?: string | null;
  }) => Promise<void>;
};

export const useMusicStorage = (): {
  sidebar: SidebarState;
  session: AIMediaMusicSession;
} => {
  const [{ data: conversationListData }, refreshConversationList] =
    useAIMediaMusicConversationList(
      { page: 1, pageSize: 1000 },
      { manual: true },
    );

  const conversations = useMemo(
    () => conversationListData?.list ?? [],
    [conversationListData?.list],
  );

  const [, fetchActiveKey] = useAIMediaMusicActiveKeyGet();
  const [, setActiveKeyReq] = useAIMediaMusicActiveKeySet({ activeKey: '' });

  const [, createConversationReq] = useAIMediaMusicConversationCreate({
    sessionKey: '',
    name: '新对话',
    provider: null,
    inputValue: null,
  });

  const [, deleteConversationReq] = useAIMediaMusicConversationDel({ id: 0 });
  const [, editConversationReq] = useAIMediaMusicConversationEdit({ id: 0 });

  const [activeKey, setActiveKey] = useState<string>('');
  const initializedRef = useRef(false);

  const activeConversation = useMemo(() => {
    if (!activeKey) return undefined;
    return conversations.find((c) => c.sessionKey === activeKey);
  }, [activeKey, conversations]);

  const getConversationByKey = useCallback(
    (key: string) => conversations.find((c) => c.sessionKey === key),
    [conversations],
  );

  const init = useCallback(async () => {
    if (initializedRef.current) return activeConversation;
    initializedRef.current = true;

    let nextActiveKey = '';
    try {
      const resp = await fetchActiveKey();
      nextActiveKey = resp.data ?? '';
      setActiveKey(nextActiveKey);
    } catch {
      message.error('加载会话失败');
    }

    let list: AIMediaConversationModel[] = [];
    try {
      const resp = await refreshConversationList({
        data: { page: 1, pageSize: 1000 },
      });
      list = resp.data?.list ?? [];
    } catch {
      message.error('加载会话失败');
    }

    if (!nextActiveKey) return undefined;
    return list.find((c) => c.sessionKey === nextActiveKey);
  }, [activeConversation, fetchActiveKey, refreshConversationList]);

  const sidebarItems: SidebarConversationItem[] = useMemo(() => {
    const getGroup = (timestamp?: number) => {
      if (!timestamp) return '更早';
      const date = new Date(timestamp);
      const now = new Date();
      const today = new Date(
        now.getFullYear(),
        now.getMonth(),
        now.getDate(),
      ).getTime();
      const yesterday = new Date(today - 24 * 60 * 60 * 1000).getTime();

      if (date.getTime() >= today) return '今日';
      if (date.getTime() >= yesterday) return '昨日';
      return '更早';
    };

    return conversations.map((c) => ({
      key: c.sessionKey,
      label: c.name || '新对话',
      group: getGroup(c.updateTime || c.createTime),
    }));
  }, [conversations]);

  const updateConversation = useCallback(
    async (data: {
      id: number;
      name?: string | null;
      provider?: string | null;
      inputValue?: string | null;
    }) => {
      try {
        await editConversationReq({
          data,
        });
        await refreshConversationList();
      } catch {
        message.error('更新会话失败');
      }
    },
    [editConversationReq, refreshConversationList],
  );

  const handleActiveChange = useCallback(
    async (key: string) => {
      setActiveKey(key);
      try {
        await setActiveKeyReq({
          data: { activeKey: key },
        });
      } catch {
        message.error('切换会话失败');
      }
    },
    [setActiveKeyReq],
  );

  const createConversation = useCallback(
    async (input?: {
      name?: string;
      provider?: string | null;
      inputValue?: string | null;
    }) => {
      const sessionKey = createId();
      const nextName = input?.name?.trim() || '新对话';

      try {
        const { data } = await createConversationReq({
          data: {
            sessionKey,
            name: nextName,
            provider: input?.provider ?? null,
            inputValue: input?.inputValue ?? null,
          },
        });
        await setActiveKeyReq({ data: { activeKey: sessionKey } });
        setActiveKey(sessionKey);
        await refreshConversationList();
        return data;
      } catch {
        message.error('创建会话失败');
        return undefined;
      }
    },
    [createConversationReq, refreshConversationList, setActiveKeyReq],
  );

  const ensureConversation = useCallback(
    async (input?: {
      name?: string;
      provider?: string | null;
      inputValue?: string | null;
    }) => {
      if (activeConversation) return activeConversation;
      return createConversation(input);
    },
    [activeConversation, createConversation],
  );

  const handleAddConversation = useCallback(async () => {
    await createConversation({ name: '新对话' });
  }, [createConversation]);

  const handleDeleteConversation = useCallback(
    async (key: string) => {
      const target = conversations.find((c) => c.sessionKey === key);
      if (!target) return;

      try {
        await deleteConversationReq({
          data: { id: target.id },
        });

        if (key === activeKey) {
          await setActiveKeyReq({ data: { activeKey: '' } });
          setActiveKey('');
        }

        await refreshConversationList();
      } catch {
        message.error('删除会话失败');
      }
    },
    [
      activeKey,
      conversations,
      deleteConversationReq,
      refreshConversationList,
      setActiveKeyReq,
    ],
  );

  const handleRenameConversation = useCallback(
    async (key: string, newName: string) => {
      const target = conversations.find((c) => c.sessionKey === key);
      if (!target) return;
      await updateConversation({ id: target.id, name: newName });
    },
    [conversations, updateConversation],
  );

  return {
    sidebar: {
      conversations: sidebarItems,
      activeKey,
      onActiveChange: handleActiveChange,
      onAddConversation: handleAddConversation,
      onDeleteConversation: handleDeleteConversation,
      onRenameConversation: handleRenameConversation,
    },
    session: {
      init,
      activeKey,
      activeConversation,
      getConversationByKey,
      createConversation,
      ensureConversation,
      updateConversation,
    },
  };
};
