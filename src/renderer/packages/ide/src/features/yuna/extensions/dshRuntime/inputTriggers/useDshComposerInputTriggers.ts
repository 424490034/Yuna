/** DSH input-trigger 与 IDE Composer 的 React 接线。 */
import { useCallback, useEffect, useRef, useState, type KeyboardEvent, type RefObject } from 'react';
import { segmentsContentKey, segmentsToWireText, type ComposerSegment } from '../../../utils/composerSegments';
import { dshRetainedSessionService } from '../sessions/dshRetainedSessionService';
import type { DshSessionBinding } from '../sessions/dshSessionScopeTypes';
import { useDshRetainedSession } from '../sessions/useDshRetainedSession';
import {
  readDshAttachmentSegments, uploadDshAttachmentSegments, type DshAttachmentSegment,
} from './dshAttachmentUpload';
import { createDshComposerExecutor, readDshComposerDraft } from './dshComposerExecutor';
import {
  dshCommandArgs, dshComposerGuard, hasDshStructuredSegments, leadingDshCommand,
  retainDshCommandSuffix, serializeDshComposerSegments,
} from './dshComposerSubmission';
import {
  cloneComposerSegments, freezeDshAttachmentSegments, sameDshSubmitGeneration,
} from './dshComposerSubmitSnapshot';
import type { DshInputTriggerController } from './dshInputTriggerController';
import { dshInputTriggerService } from './dshInputTriggerService';
import type { CommandClaim, SubmitAttachment, TriggerGuard } from './dshInputTriggerTypes';

/** Composer 只需要提供提交与通知动作。 */
export interface DshComposerTriggerOptions {
  readonly sessionId?: string;
  readonly root: RefObject<HTMLDivElement | null>;
  readonly segments: ComposerSegment[];
  readonly setSegments: (next: ComposerSegment[]) => void;
  readonly flushSegments: (sync?: boolean) => void;
  readonly onModelizedSubmit: (segments: ComposerSegment[]) => void | Promise<void>;
  readonly onFallbackSubmit: () => void | Promise<void>;
}
/** hook 暴露给菜单组件的只读快照和事件口。 */
export interface DshComposerTriggerState {
  readonly controller: DshInputTriggerController | null;
  readonly menu: ReturnType<DshInputTriggerController['menu']['getSnapshot']>;
  readonly headers: ReturnType<DshInputTriggerController['headers']['getSnapshot']>;
  readonly notice: string | null;
  readonly onSegmentsChange: (next: ComposerSegment[]) => void;
  readonly onSelectionChange: () => void;
  readonly onKeyDown: (event: KeyboardEvent<HTMLDivElement>, composing: boolean) => boolean;
  readonly submit: () => boolean;
  readonly onSubmitKey: (event: KeyboardEvent<HTMLDivElement>) => boolean;
  readonly dismissNotice: () => void;
}
/** 一次 Enter 提交的冻结身份与载荷；所有异步阶段只读取这一份快照。 */
interface PendingSubmit {
  readonly abort: AbortController;
  readonly revision: number;
  readonly key: string;
  readonly sessionId: string;
  readonly binding: DshSessionBinding;
  readonly scope: DshSessionBinding['ctx'];
  readonly controller: DshInputTriggerController;
  readonly segments: readonly ComposerSegment[];
  readonly attachments: readonly DshAttachmentSegment[];
  readonly setSegments: DshComposerTriggerOptions['setSegments'];
  readonly flushSegments: DshComposerTriggerOptions['flushSegments'];
  readonly onModelizedSubmit: DshComposerTriggerOptions['onModelizedSubmit'];
  readonly onFallbackSubmit: DshComposerTriggerOptions['onFallbackSubmit'];
  /** 提交期间新输入只用于成功后保留后缀，不参与当前载荷。 */
  continuation: readonly ComposerSegment[];
}
/** 关闭态菜单的稳定默认值。 */
const CLOSED_MENU = { open: false, hit: null, generation: 0, groups: [], highlight: null } as const;

/** 读取仍可作为提交仲裁者的 controller，并再次核对当前 retained generation。 */
function samePending(current: PendingSubmit | null, candidate: PendingSubmit): boolean {
  if (current === null || current !== candidate || candidate.abort.signal.aborted) return false;
  if (!sameDshSubmitGeneration(current, candidate)) return false;
  return dshRetainedSessionService.binding(candidate.sessionId) === candidate.binding
    && dshRetainedSessionService.scopeOf(candidate.scope) === candidate.sessionId
    && dshRetainedSessionService.sessionOf(candidate.scope) === candidate.binding.session;
}

/** 保留一个 IDE 线程，并把触发状态机绑定到真实 Composer DOM。 */
export function useDshComposerInputTriggers(options: DshComposerTriggerOptions): DshComposerTriggerState {
  const reference = useDshRetainedSession(options.sessionId, 'ide.composer');
  const [controller, setController] = useState<DshInputTriggerController | null>(null);
  const [menu, setMenu] = useState<ReturnType<DshInputTriggerController['menu']['getSnapshot']>>(CLOSED_MENU);
  const [headers, setHeaders] = useState<ReturnType<DshInputTriggerController['headers']['getSnapshot']>>(new Map());
  const [notice, setNotice] = useState<string | null>(null);
  const optionsRef = useRef(options);
  optionsRef.current = options;
  const controllerRef = useRef<DshInputTriggerController | null>(null);
  const bindingRef = useRef<DshSessionBinding | null>(null);
  const scopeRef = useRef<Record<string, unknown> | null>(null);
  const segmentsRef = useRef(options.segments);
  const contentKeyRef = useRef(segmentsContentKey(options.segments));
  const revisionRef = useRef(0);
  const claimsRef = useRef(new Map<string, CommandClaim>());
  const pendingRef = useRef<PendingSubmit | null>(null);

  const cancelPending = useCallback((reason: string): void => {
    const pending = pendingRef.current;
    if (pending !== null) pending.abort.abort(new Error(reason));
    pendingRef.current = null;
  }, []);

  /** 删除已不存在的 chip claim，防止历史恢复或删除后继续命中旧闭包。 */
  const pruneClaims = useCallback((segments: readonly ComposerSegment[]): void => {
    const alive = new Set(segments.filter(item => item.kind === 'dsh_command').map(item => item.id));
    for (const id of claimsRef.current.keys()) if (!alive.has(id)) claimsRef.current.delete(id);
  }, []);

  /** 草稿变化只更新提交后的 continuation；已经冻结的载荷保持原样。 */
  const rememberContinuation = useCallback((next: readonly ComposerSegment[]): void => {
    const pending = pendingRef.current;
    if (pending !== null) pending.continuation = cloneComposerSegments(next);
  }, []);

  const setSegments = useCallback((next: ComposerSegment[]): void => {
    const key = segmentsContentKey(next);
    if (key !== contentKeyRef.current) {
      contentKeyRef.current = key;
      revisionRef.current += 1;
    }
    segmentsRef.current = next;
    rememberContinuation(next);
    pruneClaims(next);
    optionsRef.current.setSegments(next);
  }, [pruneClaims, rememberContinuation]);

  const executor = useCallback(() => createDshComposerExecutor({
    getRoot: () => optionsRef.current.root.current,
    getRevision: () => revisionRef.current,
    setSegments,
    registerClaim: (id, claim) => claimsRef.current.set(id, claim),
    onDshReferenceOpen: (source, ref, appearance) => controllerRef.current?.openReference(source, { ref, appearance }) ?? false,
  }), [setSegments]);

  const track = useCallback((active = controllerRef.current): void => {
    if (active === null) return;
    const state = readDshComposerDraft(optionsRef.current.root.current);
    const tier: TriggerGuard['tier'] = pendingRef.current === null ? dshComposerGuard(segmentsRef.current) : 'frozen';
    active.track(state.draft, state.caret, { tier }, revisionRef.current);
  }, []);

  useEffect(() => {
    let scope: DshSessionBinding['ctx'] | undefined;
    let binding: DshSessionBinding | undefined;
    try { scope = reference?.binding.ctx; binding = reference?.binding; } catch { scope = undefined; }
    if (scope === undefined || binding === undefined || binding.ctx !== scope || dshInputTriggerService === undefined) {
      cancelPending('DSH retained scope unavailable');
      controllerRef.current = null;
      bindingRef.current = null;
      scopeRef.current = null;
      setController(null);
      setMenu(CLOSED_MENU);
      setHeaders(new Map());
      return;
    }
    let current: DshInputTriggerController;
    try { current = dshInputTriggerService.sessionOf(scope); }
    catch (error) { console.error('[dsh-input-trigger] failed to attach retained Composer scope', error); return; }
    const offExecutor = dshInputTriggerService.bindExecutor(scope, executor());
    controllerRef.current = current;
    bindingRef.current = binding;
    scopeRef.current = scope;
    setController(current);
    const sync = (): void => { setMenu(current.menu.getSnapshot()); setHeaders(current.headers.getSnapshot()); };
    const offMenu = current.menu.subscribe(sync);
    const offHeaders = current.headers.subscribe(sync);
    const offRoster = dshInputTriggerService.subscribeRoster(() => { sync(); track(current); });
    sync();
    track(current);
    return (): void => {
      cancelPending('DSH retained generation changed');
      offMenu();
      offHeaders();
      offRoster();
      offExecutor();
      if (controllerRef.current === current) controllerRef.current = null;
      if (bindingRef.current === binding) bindingRef.current = null;
      if (scopeRef.current === scope) scopeRef.current = null;
    };
  }, [reference, executor, track, cancelPending]);

  useEffect(() => {
    const key = segmentsContentKey(options.segments);
    if (key !== contentKeyRef.current) {
      contentKeyRef.current = key;
      revisionRef.current += 1;
      pruneClaims(options.segments);
    }
    segmentsRef.current = [...options.segments];
    rememberContinuation(options.segments);
    track();
  }, [options.segments, controller, track, pruneClaims, rememberContinuation]);

  useEffect(() => () => cancelPending('Composer unmounted'), [cancelPending]);
  useEffect(() => () => cancelPending('IDE thread changed'), [options.sessionId, cancelPending]);

  const onSegmentsChange = useCallback((next: ComposerSegment[]): void => {
    // 在途手续只冻结提交载荷；官方允许继续输入，并在命令成功后保留合法后缀。
    setSegments(next);
    queueMicrotask(() => track());
  }, [setSegments, track]);
  const onSelectionChange = useCallback(() => track(), [track]);

  /** 运行一次冻结提交；只有当前代际仍有效时才能调用插件或 Host。 */
  const runSubmission = useCallback(async (pending: PendingSubmit): Promise<void> => {
    const active = pending.controller;
    const line = segmentsToWireText([...pending.segments]);
    const trimmed = line.trim();
    const command = leadingDshCommand(pending.segments);
    const structured = hasDshStructuredSegments(pending.segments);
    const valid = (): boolean => samePending(pendingRef.current, pending)
      && controllerRef.current === pending.controller
      && bindingRef.current === pending.binding
      && scopeRef.current === pending.scope
      && optionsRef.current.sessionId === pending.sessionId;
    const serializeAttachments = async (claim: CommandClaim): Promise<SubmitAttachment[] | null> => {
      if (pending.attachments.length === 0) return [];
      if (claim.attachments !== true) { setNotice(`命令 ${claim.name} 不接受附件`); return null; }
      return uploadDshAttachmentSegments({
        threadId: pending.sessionId,
        attachments: pending.attachments,
        signal: pending.abort.signal,
      });
    };
    const replaceFromSnapshot = (next: readonly ComposerSegment[]): void => {
      const snapshot = [...next];
      const nextKey = segmentsContentKey(snapshot);
      pending.setSegments(snapshot);
      segmentsRef.current = snapshot;
      if (nextKey !== contentKeyRef.current) {
        contentKeyRef.current = nextKey;
        revisionRef.current += 1;
      }
      // Release this attempt before flushSync can render subscribers. The draft
      // hook already points at the replacement, and a render-time track must
      // see it as the new editable draft rather than the frozen submission.
      if (pendingRef.current === pending) pendingRef.current = null;
      pending.flushSegments(true);
    };
    const settleCommand = async (claim: CommandClaim, submitLine: string): Promise<void> => {
      const attachments = await serializeAttachments(claim);
      if (attachments === null || !valid()) return;
      const result = await claim.submit(dshCommandArgs(submitLine, claim.token), pending.scope, attachments);
      if (!valid()) return;
      if (result.kind === 'success') replaceFromSnapshot(retainDshCommandSuffix(pending.continuation, pending.segments));
      else setNotice(result.text ?? 'DSH 命令执行失败');
      if (result.kind === 'success' && result.text !== undefined) setNotice(result.text);
    };
    try {
      if (command !== undefined) {
        let claim = claimsRef.current.get(command.id);
        if (claim === undefined) {
          claim = await active.resolveClaim(command.token || `/${command.name}`, pending.abort.signal);
          if (!valid()) return;
          if (claim !== undefined) claimsRef.current.set(command.id, claim);
        }
        if (claim === undefined) { setNotice(`无法恢复 DSH 命令 ${command.name}`); return; }
        await settleCommand(claim, line);
        return;
      }

      let outcome: Awaited<ReturnType<DshInputTriggerController['adjudicate']>> | undefined;
      if (trimmed.startsWith('/')) {
        outcome = await active.adjudicate(trimmed, pending.abort.signal, { attachments: pending.attachments.length });
      }
      if (!valid()) return;
      if (outcome === undefined) {
        if (structured) {
          const modelSegments = await serializeDshComposerSegments(pending.segments, active, pending.abort.signal);
          if (!valid()) return;
          await pending.onModelizedSubmit(modelSegments);
          if (valid()) replaceFromSnapshot([]);
        } else await pending.onFallbackSubmit();
        return;
      }
      if (outcome === 'handled') return;
      if ('claim' in outcome) {
        await settleCommand(outcome.claim, line);
        return;
      }
      active.applyOutcome(outcome, { start: 0, end: line.length, draftRev: pending.revision });
      queueMicrotask(() => track(active));
    } catch (error) {
      if (!valid() || pending.abort.signal.aborted) return;
      console.error('[dsh-input-trigger] submit failed', error);
      setNotice(error instanceof Error ? error.message : 'DSH 命令处理失败');
    } finally {
      if (pendingRef.current === pending) pendingRef.current = null;
      if (controllerRef.current === pending.controller) queueMicrotask(() => track(pending.controller));
    }
  }, [track]);

  /** 所有发送入口共用的 DSH 提交裁决；返回 true 表示本次发送已由 DSH 接管。 */
  const submit = useCallback((): boolean => {
    if (pendingRef.current !== null) return true;
    const active = controllerRef.current;
    const frozenSegments = cloneComposerSegments(segmentsRef.current);
    const structured = hasDshStructuredSegments(frozenSegments);
    if (active === null) {
      if (!structured) return false;
      setNotice('当前 IDE 线程没有可用的 DSH retained scope');
      return true;
    }
    const binding = bindingRef.current;
    const scope = scopeRef.current;
    if (binding === null || scope === null || binding.ctx !== scope || dshRetainedSessionService.sessionOf(scope) !== binding.session) {
      setNotice('当前 IDE 线程没有可用的 DSH retained scope');
      return true;
    }
    const line = segmentsToWireText(frozenSegments).trim();
    if (!structured && !line.startsWith('/')) return false;
    const currentOptions = optionsRef.current;
    const pending: PendingSubmit = {
      abort: new AbortController(),
      revision: revisionRef.current,
      key: contentKeyRef.current,
      sessionId: binding.sessionId,
      binding,
      scope,
      controller: active,
      segments: Object.freeze(frozenSegments),
      attachments: freezeDshAttachmentSegments(readDshAttachmentSegments(frozenSegments)),
      setSegments: currentOptions.setSegments,
      flushSegments: currentOptions.flushSegments,
      onModelizedSubmit: currentOptions.onModelizedSubmit,
      onFallbackSubmit: currentOptions.onFallbackSubmit,
      continuation: cloneComposerSegments(frozenSegments),
    };
    pendingRef.current = pending;
    void runSubmission(pending);
    return true;
  }, [runSubmission]);

  /** Enter 只负责按键门禁；具体提交与发送按钮共用同一入口。 */
  const onSubmitKey = useCallback((event: KeyboardEvent<HTMLDivElement>): boolean => {
    if (event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing) return false;
    if (!submit()) return false;
    event.preventDefault();
    return true;
  }, [submit]);

  const onKeyDown = useCallback((event: KeyboardEvent<HTMLDivElement>, composing: boolean): boolean => {
    const active = controllerRef.current;
    if (active === null || composing) return false;
    track(active);
    const key = event.key === 'ArrowUp' ? 'up' : event.key === 'ArrowDown' ? 'down'
      : event.key === 'Escape' ? 'escape' : event.key === 'Tab' ? (event.shiftKey ? 'tabBack' : 'tab')
        : event.key === 'Enter' && !event.shiftKey ? 'enter' : null;
    if (key !== null) {
      const outcome = active.arbitrate(key, composing);
      if (outcome !== 'pass') {
        event.preventDefault();
        if (outcome === 'pick-highlighted') queueMicrotask(() => track(active));
        return true;
      }
    }
    if ((event.key === ' ' || event.key === 'Spacebar') && active.onSpace()) {
      event.preventDefault();
      queueMicrotask(() => track(active));
      return true;
    }
    return false;
  }, [track]);

  return {
    controller, menu, headers, notice, onSegmentsChange, onSelectionChange, onKeyDown, submit, onSubmitKey,
    dismissNotice: () => setNotice(null),
  };
}
