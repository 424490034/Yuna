export type AIMediaRoute = 'image' | 'video' | 'music';

export type AIMediaSessionStateModel = {
  id: number;
  type: AIMediaRoute;
  activeKey: string;
  createTime?: number;
  updateTime?: number;
};

export type AIMediaConversationModel = {
  id: number;
  type: AIMediaRoute;
  sessionKey: string;
  name: string | null;
  provider: string | null;
  inputValue: string | null;
  createTime?: number;
  updateTime?: number;
};

export type AIMediaMessageModel = {
  id: number;
  main_id: number;
  messageKey: string;
  role: string;
  content: string;
  createTime?: number;
  updateTime?: number;
};

export type AIMediaTaskModel = {
  id: number;
  main_id: number;
  taskId: string;
  kind: string;
  provider: string;
  status: string;
  prompt: string;
  task: string;
  errorMessage?: string | null;
  createTime?: number;
  updateTime?: number;
};
