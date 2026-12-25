/** 团队任务板错误码（与外部返回的 JSON error 字段一致） */
export type TeamMachineError =
  | 'TEAM_DISABLED'
  | 'TEAM_TASK_INVALID'
  | 'TEAM_TASK_NOT_FOUND'
  | 'TEAM_TASK_STALE_REVISION'
  | 'TEAM_TASK_FORBIDDEN'
  | 'TEAM_TASK_BLOCKED'
  | 'TEAM_TASK_LIMIT'
  | 'TEAM_STATE_CORRUPT'
  | 'TEAM_TASK_PERSISTENCE_UNCONFIRMED';

/** 任务板错误：带稳定错误码，便于桥两端识别 */
export class TeamError extends Error {
  /** 机器可读错误码 */
  readonly code: TeamMachineError;

  /** 构造 */
  constructor(code: TeamMachineError, detail?: string) {
    super(detail ? `${code}: ${detail}` : code);
    this.name = 'TeamError';
    this.code = code;
  }
}

/** 错误构造工厂（传给纯逻辑层） */
export function teamErrorFactory(code: TeamMachineError, detail?: string): Error {
  return new TeamError(code, detail);
}

/** 从任意异常提取错误码 */
export function extractTeamErrorCode(e: unknown): TeamMachineError | undefined {
  if (e instanceof TeamError) return e.code;
  if (e && typeof e === 'object' && 'code' in e) {
    const c = (e as { code?: unknown }).code;
    if (typeof c === 'string' && c.startsWith('TEAM_')) return c as TeamMachineError;
  }
  return undefined;
}
