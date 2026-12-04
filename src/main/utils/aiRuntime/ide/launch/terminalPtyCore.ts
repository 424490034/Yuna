// info PTY 会话核心入口：汇总类型、node-pty 后端与 PTY 会话实现

export { nodePtyBackend } from './terminalPtyBackend'
export { TerminalPtySession, createTerminalPtySession } from './terminalPtySessionCore'
export { respondToTerminalQueries, TerminalQueryResponder } from './terminalQueryResponder'
export {
  DEFAULT_TERMINAL_PTY_COLS,
  DEFAULT_TERMINAL_PTY_OUTPUT_CHARS,
  DEFAULT_TERMINAL_PTY_ROWS,
  DEFAULT_TERMINAL_PTY_STOP_TIMEOUT_MS,
  MAX_TERMINAL_PTY_DIMENSION,
  MIN_TERMINAL_PTY_COLS,
  MIN_TERMINAL_PTY_ROWS,
  TerminalPtyError,
} from './terminalPtyTypes'
export type {
  PtySnapshotInput,
  TerminalPtyBackend,
  TerminalPtyCommand,
  TerminalPtyDisposable,
  TerminalPtyErrorCode,
  TerminalPtyExitInfo,
  TerminalPtyProcess,
  TerminalPtySessionOptions,
  TerminalPtySnapshot,
  TerminalPtySpawnOptions,
  TerminalPtyStatus,
} from './terminalPtyTypes'
