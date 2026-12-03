// info Super-agent 错误码与理由码契约：后端按码抛错，前端按码本地化
// info 错误码二分 missing(404) / refused(400)，调用方无需自行判断

/** 拒绝类别：记录不存在 / 请求被拒 */
export type SaUserErrorKind = 'missing' | 'refused';

/** 用户可见错误码表：码 → [类别, 英文模板]（模板给模型看，前端按码本地化给人看） */
export const SA_USER_ERRORS = {
  unknownTicket: ['missing', 'Unknown ticket'],
  unknownProblem: ['missing', 'Unavailable Eval not found'],
  unknownTrigger: ['missing', 'Unknown trigger'],
  unknownAssignment: ['missing', 'Unknown assignment'],
  unknownBlock: ['missing', 'Unknown settings block: {block}'],
  unknownPromptRevision: ['missing', 'Unknown prompt revision {revision}'],
  unknownPromptPart: ['refused', 'Unknown built-in prompt part {part}'],
  emptyRequest: ['refused', 'Request text is required'],
  ticketEnded: ['refused', 'Ticket has ended'],
  noQuestion: ['refused', 'Ticket has no question waiting for a person; deliver facts with a note instead'],
  assignmentEnded: ['refused', 'Assignment has ended; a newer assignment owns this ticket'],
  evalFinished: [
    'refused',
    'Eval {eval} has finished or a later eval replaced it; decide the trigger current eval',
  ],
  notAdmissible: ['refused', 'Trigger is not admissible: {reason}'],
  notExplicit: [
    'refused',
    'An accept through orchestrator_route is for explicit requests from allowed senders; assess proactive candidates with orchestrator_eval and orchestrator_eval_decide',
  ],
  ticketStopped: [
    'refused',
    'A person stopped this ticket; new work needs an accept through orchestrator_route',
  ],
  mandateRevoked: [
    'refused',
    'The current policy no longer holds this ticket mandate; new work needs an accept through orchestrator_route',
  ],
  notRetryable: [
    'refused',
    'Only an open ticket can be retried, and only when its worker last reported failed or blocked and no person has sent a message since, or when delivering an Input to its worker failed',
  ],
  sourceThread: ['refused', 'This is the thread the ticket started on; it stays subscribed'],
  followedThread: [
    'refused',
    'This thread is the ticket own, such as its pull request; it stays subscribed',
  ],
  notFollowing: ['refused', 'This ticket does not follow that thread'],
  questionWithResult: [
    'refused',
    'A question for a person cannot also be a ready result or an answer; report it separately',
  ],
  askerWithoutQuestion: ['refused', 'The message that raised a question needs the question it raised'],
  notAsker: [
    'refused',
    'A question must name the person message that raised it, which reached this ticket',
  ],
  notAnswerable: [
    'refused',
    'An answer must name the person question it answers, which reached this ticket',
  ],
  ackEnded: ['refused', 'Ticket ended; do not acknowledge historical requests'],
  notReached: ['refused', 'Trigger does not belong to this worker'],
  handedBack: ['refused', 'This ticket handed that trigger back already'],
  handedBackHere: [
    'refused',
    'The worker of this ticket handed that trigger back as beyond it: accept it as new work, attach it to another ticket, or ignore it',
  ],
  workerDecides: [
    'refused',
    'This message reached ticket {tickets} on its thread: its worker decides whether it belongs there and hands back what does not, which then arrives as a candidate. Only a stop goes through orchestrator_route, with kind stop',
  ],
  ackNoChannel: ['refused', 'Acknowledgement requires an assigned human source message'],
  ackNotPerson: ['refused', 'Use the original human trigger, not a bot, CI or worker report'],
  notReady: [
    'refused',
    'Ticket is not ready for delivery. Keep progress internal and wait for a verified ready report; do not relabel progress as an answer or send it through another channel.',
  ],
  notAttention: [
    'refused',
    'Attention requires the ticket current attention question in human_action. Routine unfinished work stays internal.',
  ],
  notQuestion: ['refused', 'An answer must target the original human question, not a worker report or automated trigger'],
  noAnswer: [
    'refused',
    'No worker answer is ready for this human trigger. Wait for the worker report, or request one with orchestrator_ticket_request_status, which acts only on a worker that reported waiting; ordinary progress cannot be relabelled as an answer.',
  ],
  noChannel: ['refused', 'No reply channel for this ticket or trigger'],
  panelOnlyEnvironment: [
    'refused',
    'The execution environment (ticket directory, prepare command, blocked commands) can only be changed in the management panel',
  ],
  panelOnlyAccounts: [
    'refused',
    'Source fields that setup reads, such as account CLIs, can only be changed in the management panel',
  ],
  setupComplete: ['refused', 'Setup is complete'],
  modelUnavailable: ['refused', 'The {block} model is not available: {error}'],
  promptTooLong: ['refused', 'Prompt configuration exceeds {limit} characters'],
  promptPlaceholders: [
    'refused',
    'The {part} template must keep {placeholders}, which the system fills in',
  ],
  promptPartEmpty: ['refused', 'The {part} part cannot be empty; reset it to follow its built-in text'],
  sourceNotInstalled: ['refused', 'The {source} Source kind is not installed'],
  noLabels: ['refused', 'This Source has no names to refresh'],
  nothingToSync: [
    'refused',
    'The {source} Source part of the Policy has nothing to sync from, or the Source is off or waiting for setup',
  ],
} as const satisfies Record<string, readonly [SaUserErrorKind, string]>;

/** 用户可见错误码类型 */
export type SaUserErrorCode = keyof typeof SA_USER_ERRORS;

/** 理由码表：码 → 英文模板（决策理由 / 过滤原因 / 结束原因共用） */
export const SA_REASONS = {
  said: '{text}',
  timeout: 'Assessment timed out',
  policyChanged: 'Policy changed during assessment',
  noAdmissible: 'No admissible trigger',
  startedTicket: 'Already started ticket {ticket}',
  acceptedBefore: 'Trigger {trigger} was accepted before',
  routed: 'Routed to ticket {ticket}',
  explicitRouted: 'Explicit request from an allowed sender routed by the orchestrator',
  humanStop: 'Human asked to stop',
  legacyImport: 'Imported from the pre-domain-model task record',
  forwarded: 'Forwarded to the worker of the Ticket already on this Thread',
  senderNotMember: 'The sender is not on the Source list',
  retried: 'Retried by a person',
  hostRestarted: 'Super-agent restarted',
  stopUnknown: 'Stop target is unknown or already ended',
  stopNotExplicit: 'A stop needs an explicit request from a sender on the list',
  directionUnsettled:
    'Implementation intent or target direction is not established, or a product/design decision is still required',
  noRuleMatched: 'No enabled admission rule matched',
  ignoredFromCard: 'Ignored from its card, without a rule assessment',
  observed: 'Observe mode: would accept ({text})',
} as const;

/** 理由码类型（允许 Source 侧发自定义字面码） */
export type SaReasonCode = keyof typeof SA_REASONS;

/** 理由结构：可带 values 插值与 triggerId（批次内定位） */
export interface SaReason {
  /** 理由码（内置码或 Source 自定义字面码） */
  code: SaReasonCode | (string & {});
  /** 模板插值值 */
  values?: Record<string, string>;
  /** 批次内定位的触发 id */
  triggerId?: string;
}

/**
 * 判定错误码类别是否为 missing（不存在），供 HTTP 层映射 404 / 400。
 * @param code 错误码
 * @returns 是否为 missing
 */
export function isSaUserErrorMissing(code: SaUserErrorCode): boolean {
  return SA_USER_ERRORS[code][0] === 'missing';
}

/**
 * 渲染理由文本（多条用 ; 连接，未知码回退原码，带 triggerId 时前缀）。
 * @param reasons 单条或数组
 * @returns 可读理由文本
 */
export function renderSaReasonText(reasons: readonly SaReason[] | SaReason | undefined): string {
  const list = [reasons ?? []].flat() as SaReason[];
  return list
    .map((reason) => {
      const template: string = SA_REASONS[reason.code as SaReasonCode] ?? reason.code;
      const text = template.replace(/\{(\w+)\}/g, (match, name: string) => reason.values?.[name] ?? match);
      return reason.triggerId ? `${reason.triggerId}: ${text}` : text;
    })
    .join('; ');
}
