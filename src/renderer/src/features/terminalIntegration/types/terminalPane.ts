export type TerminalIntegrationLayoutMode = 'tab' | 'grid';

export type TerminalPaneInfo = {
  id: string;
  title: string;
  sessionId?: string;
  projectId?: number;
  projectName?: string;
  path?: string;
  order?: string;
  autoExec?: boolean;
  sessionVersion?: number;
};

export type TerminalProjectOption = {
  id: number;
  projectName: string;
  projectLocalPath: string;
};
