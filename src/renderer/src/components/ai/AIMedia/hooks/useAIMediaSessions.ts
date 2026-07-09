import { useMemo } from 'react';
import { useImageStorage } from './storage/useImageStorage';
import { useMusicStorage } from './storage/useMusicStorage';
import { useVideoStorage } from './storage/useVideoStorage';

type AIMediaRoute = 'image' | 'video' | 'music';

type SidebarState = {
  conversations: { key: string; label: string; group?: string }[];
  activeKey: string;
  onActiveChange: (key: string) => void;
  onAddConversation: () => void;
  onDeleteConversation: (key: string) => void;
  onRenameConversation: (key: string, newName: string) => void;
};

export const useAIMediaSessions = (
  route: AIMediaRoute,
): {
  sidebar: SidebarState;
  sessions: {
    image: ReturnType<typeof useImageStorage>['session'];
    video: ReturnType<typeof useVideoStorage>['session'];
    music: ReturnType<typeof useMusicStorage>['session'];
  };
} => {
  const image = useImageStorage();
  const video = useVideoStorage();
  const music = useMusicStorage();

  const sidebar = useMemo(() => {
    if (route === 'image') return image.sidebar;
    if (route === 'video') return video.sidebar;
    return music.sidebar;
  }, [image.sidebar, music.sidebar, route, video.sidebar]);

  return {
    sidebar,
    sessions: {
      image: image.session,
      video: video.session,
      music: music.session,
    },
  };
};
