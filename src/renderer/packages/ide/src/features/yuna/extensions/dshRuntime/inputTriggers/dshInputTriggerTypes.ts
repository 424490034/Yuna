/** DSH 输入触发器使用的官方契约类型（与 ui-input-trigger / ui-conversation 公开面一致）。 */
import type { ComponentType } from 'react';

/** 官方共享图标组件的最小属性面；不要求插件依赖 IDE 的图标实现。 */
export interface IconProps {
  readonly size?: number;
  readonly className?: string;
}

/** 触发器字符。 */
export type TriggerChar = '/' | '@';
/** 触发器在草稿中的位置。 */
export type TriggerPosition = 'leading' | 'inline';
/** 选择候选的入口。 */
export type PickVia = 'menu' | 'space' | 'enter';
/** 选择动作：确认或下钻。 */
export type PickAction = 'pick' | 'drill';
/** 草稿中的字符区间与 CAS revision。 */
export interface TokenSpan { readonly start: number; readonly end: number; readonly draftRev: number }
/** 模型对结构化引用的解析结果。 */
export interface ReferenceInsert {
  readonly source: string; readonly ref: string; readonly label: string;
  readonly appearance?: 'session' | 'file' | 'folder'; readonly clipboardText: string;
}
/** 命令提交时可随附的附件载荷。 */
export type SubmitAttachment =
  | { readonly type: 'image'; readonly mediaType: 'image/png' | 'image/jpeg' | 'image/webp' | 'image/gif'; readonly data: string; readonly name?: string }
  | { readonly type: 'file'; readonly receiptId: string };
/** 命令或普通提交的结算结果。 */
export interface SubmitOutcome { readonly kind: 'success' | 'error'; readonly text?: string }
/** 命令声明与提交回调。 */
export interface CommandClaim {
  readonly name: string; readonly token: string; readonly hint?: string; readonly attachments?: boolean;
  submit(args: string, actx: unknown, attachments: readonly SubmitAttachment[]): Promise<SubmitOutcome>;
}
/** source pick 后返回给输入机的动作。 */
export type PickOutcome =
  | { readonly claim: CommandClaim } | { readonly insert: ReferenceInsert }
  | { readonly text: string; readonly continue?: boolean } | 'handled' | undefined;
/** 单个菜单候选。 */
export interface InputTriggerCandidate {
  readonly name: string; readonly label?: string; readonly description?: string;
  readonly icon?: 'file' | 'folder' | 'session' | ComponentType<IconProps>;
  readonly hint?: string; readonly section?: string; readonly value?: string; readonly drill?: boolean;
}
/** 菜单头部面包屑。 */
export interface InputTriggerCrumb { readonly label: string; readonly value: string; readonly current?: boolean }
/** source 收到的候选查询。 */
export interface CandidateRequest {
  readonly query: string; readonly quoted?: boolean; readonly position: TriggerPosition;
  readonly drilled: boolean; readonly signal: AbortSignal;
}
/** source 收到的 header 查询。 */
export interface HeaderRequest { readonly query: string; readonly quoted?: boolean; readonly drilled: boolean }
/** source 收到的 pick 上下文。 */
export interface InputTriggerPick {
  readonly candidate: InputTriggerCandidate; readonly session: ClientSessionContext;
  readonly position: TriggerPosition; readonly via: PickVia; readonly action: PickAction; readonly span: TokenSpan;
}
/** 引用模型序列化契约。 */
export interface ReferenceCodec {
  clipboardText(ref: string): string;
  serialize(ref: string, signal: AbortSignal): Promise<string>;
}
/** 插件可向宿主声明的完整触发器 source。 */
export interface InputTriggerSource {
  readonly trigger: TriggerChar; readonly name: string; readonly order?: number; readonly showGroupTitle?: boolean;
  candidates(session: ClientSessionContext, req: CandidateRequest): Promise<readonly InputTriggerCandidate[]>;
  header?(session: ClientSessionContext, req: HeaderRequest): readonly InputTriggerCrumb[] | undefined;
  onPick(pick: InputTriggerPick): PickOutcome;
  matchSpace?(session: ClientSessionContext, token: string): PickOutcome;
  matchEnter?(session: ClientSessionContext, line: string, signal: AbortSignal, envelope: SubmitEnvelope): Promise<PickOutcome>;
  matchClaim?(session: ClientSessionContext, token: string, signal: AbortSignal): Promise<CommandClaim | undefined>;
  warm?(session: ClientSessionContext): void;
  lexicon?(session: ClientSessionContext): readonly string[] | undefined;
  subscribeLexicon?(session: ClientSessionContext, listener: () => void): () => void;
  openReference?(session: ClientSessionContext, reference: Pick<ReferenceInsert, 'ref' | 'appearance'>): boolean;
  readonly codec?: ReferenceCodec;
}
/** source 可见的稳定会话投影。 */
export interface ClientSessionContext { readonly sessionId: string }
/** Enter  adjudication 可见的附件丰度。 */
export interface SubmitEnvelope { readonly attachments: number }
/** 输入阶段对应的触发器门禁。 */
export interface TriggerGuard { readonly tier: 'plain' | 'claimed' | 'frozen' }
/** 键盘仲裁输入。 */
export type ArbitrateKey = 'up' | 'down' | 'escape' | 'tabBack' | 'enter' | 'tab';
/** 键盘仲裁结果。 */
export type ArbitrateOutcome = 'pass' | 'consumed' | 'pick-highlighted';
/** 检测得到的 trigger hit。 */
export interface TriggerHit {
  readonly trigger: TriggerChar; readonly query: string; readonly quoted: boolean;
  readonly position: TriggerPosition; readonly span: TokenSpan;
}
