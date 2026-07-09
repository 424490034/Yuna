export type TerminalSessionStatus = 'running' | 'exited';

export type TerminalSessionCreateParams = {
  sessionId?: string;
  cwd?: string;
  cols?: number;
  rows?: number;
};

export type TerminalSessionAttachParams = {
  sessionId: string;
};

export type TerminalSessionDetachParams = {
  sessionId: string;
};

export type TerminalSessionInputParams = {
  sessionId: string;
  data: string;
};

export type TerminalSessionResizeParams = {
  sessionId: string;
  cols: number;
  rows: number;
};

export type TerminalSessionCloseParams = {
  sessionId: string;
};

export type TerminalSessionSnapshot = {
  sessionId: string;
  pid: number;
  cwd: string;
  status: TerminalSessionStatus;
  output: string;
  exitCode?: number;
  signal?: number;
};

export type TerminalSessionOutputEvent = {
  sessionId: string;
  data: string;
};

export type TerminalSessionExitEvent = {
  sessionId: string;
  exitCode: number;
  signal?: number;
};
