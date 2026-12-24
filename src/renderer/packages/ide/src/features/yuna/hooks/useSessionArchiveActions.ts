/**
 * 会话归档动作控制器：统一串行提交、活动确认、批量结果与提示状态。
 */

import { useCallback, useMemo, useRef, useState } from 'react';
import type { ThreadInfo } from '../../../../../agent-chat/src/types/threadTypes';
import type {
  SessionArchiveConfirmRequest,
  SessionArchiveNoticeState,
} from '../types/sessionArchiveTypes';
import { getDshWorkspacesHostService } from '../../../../../agent-chat/src/extensions/dshRuntime/dshWorkspaceHostAdapter';
import {
  readBulkActiveSessionCount,
  readSessionArchiveActivities,
  sessionArchiveErrorMessage,
} from '../utils/sessionArchiveFailure';
import { normWorkspaceRootKey } from '../../../../../agent-chat/src/utils/workspaceRootKey';

/** 归档动作 Hook 入参。 */
export interface SessionArchiveActionsInput {
  /** 当前主会话 id。 */
  readonly currentId: string | null;
  /** 按会话 id 读取展示标题。 */
  readonly titleOf: (sessionId: string) => string;
  /** 写入成功后刷新会话列表。 */
  readonly refresh: () => Promise<unknown>;
  /** 当前会话进入归档后返回新会话页。 */
  readonly onArchivedCurrent: (sessionId: string) => Promise<void> | void;
  /** 把共享筛选切到显示归档。 */
  readonly onFilterShowArchived: () => void;
}

/** 归档动作与反馈状态。 */
export interface SessionArchiveActions {
  /** 正在归档或取消归档的会话 id。 */
  readonly busyIds: ReadonlySet<string>;
  /** 项目批量归档进行中。 */
  readonly archiveAllBusy: boolean;
  /** 活动确认框提交进行中。 */
  readonly confirmBusy: boolean;
  /** 当前活动确认请求。 */
  readonly confirmRequest: SessionArchiveConfirmRequest | null;
  /** 活动确认提交失败文案。 */
  readonly confirmError: string | null;
  /** 当前归档反馈。 */
  readonly notice: SessionArchiveNoticeState | null;
  /** 归档单个会话。 */
  archive(thread: Pick<ThreadInfo, 'id'>): Promise<void>;
  /** 取消归档单个会话，返回是否成功。 */
  unarchive(sessionId: string): Promise<boolean>;
  /** 按项目路径归档全部未归档会话。 */
  archiveAll(workspacePath: string): Promise<void>;
  /** 确认停止并归档当前请求。 */
  confirmArchive(): Promise<void>;
  /** 取消活动确认。 */
  cancelConfirm(): void;
  /** 关闭当前提示。 */
  dismissNotice(): void;
  /** 撤销单条归档提示。 */
  undoArchive(notice: SessionArchiveNoticeState): Promise<void>;
  /** 从提示切到显示归档筛选并关闭提示。 */
  showArchivedFromNotice(): void;
  /** 提示归档行暂不可打开，需先取消归档。 */
  notifyArchivedNotOpenable(): void;
}

/**
 * 绑定 DSH 工作区归档服务并管理界面所需的进行中状态、确认框与提示。
 * @param input 当前会话、归档集合与宿主管线
 * @returns 归档动作控制器
 */
export function useSessionArchiveActions({
  currentId,
  titleOf,
  refresh,
  onArchivedCurrent,
  onFilterShowArchived,
}: SessionArchiveActionsInput): SessionArchiveActions {
  /** 行级进行中集合的状态镜像 */
  const [busyIds, setBusyIds] = useState<ReadonlySet<string>>(new Set());
  /** 行级进行中集合的同步守卫，防同一 tick 重复提交 */
  const busyIdsRef = useRef<Set<string>>(new Set());
  /** 项目批量归档进行中 */
  const [archiveAllBusy, setArchiveAllBusy] = useState(false);
  /** 项目批量归档同步守卫 */
  const archiveAllBusyRef = useRef(false);
  /** 活动确认提交进行中 */
  const [confirmBusy, setConfirmBusy] = useState(false);
  /** 活动确认同步守卫 */
  const confirmBusyRef = useRef(false);
  /** 待确认的运行中归档请求 */
  const [confirmRequest, setConfirmRequest] = useState<SessionArchiveConfirmRequest | null>(null);
  /** 确认请求状态镜像，供异步续体读取 */
  const confirmRequestRef = useRef<SessionArchiveConfirmRequest | null>(null);
  /** 活动确认失败文案 */
  const [confirmError, setConfirmError] = useState<string | null>(null);
  /** 当前反馈提示 */
  const [notice, setNotice] = useState<SessionArchiveNoticeState | null>(null);
  /** 提示键递增器 */
  const noticeKeyRef = useRef(0);

  /**
   * 发布一条新提示并覆盖旧提示。
   * @param next 不含 key 的提示内容
   */
  const pushNotice = useCallback(
    (next: Omit<SessionArchiveNoticeState, 'key'>) => {
      noticeKeyRef.current += 1;
      setNotice({ ...next, key: noticeKeyRef.current });
    },
    [],
  );

  /**
   * 尝试占用行级进行中标记。
   * @param sessionId 目标会话
   * @returns 本次是否成功占用
   */
  const beginRowBusy = useCallback((sessionId: string): boolean => {
    if (busyIdsRef.current.has(sessionId)) {
      return false;
    }
    /** 加入当前会话后的新集合 */
    const next = new Set(busyIdsRef.current);
    next.add(sessionId);
    busyIdsRef.current = next;
    setBusyIds(next);
    return true;
  }, []);

  /**
   * 释放行级进行中标记。
   * @param sessionId 目标会话
   */
  const endRowBusy = useCallback((sessionId: string) => {
    if (!busyIdsRef.current.has(sessionId)) {
      return;
    }
    /** 移除当前会话后的新集合 */
    const next = new Set(busyIdsRef.current);
    next.delete(sessionId);
    busyIdsRef.current = next;
    setBusyIds(next);
  }, []);

  /** 静默刷新列表；刷新失败不回滚已成功的归档。 */
  const refreshQuietly = useCallback(async () => {
    try {
      await refresh();
    } catch (error) {
      console.warn('[session-archive] 归档后刷新列表失败', error);
    }
  }, [refresh]);

  /**
   * 单条归档成功后的提示与当前会话退场。
   * @param kind 安静归档或停止并归档
   * @param sessionId 会话 id
   */
  const finishSingleArchive = useCallback(
    async (kind: 'archived' | 'stoppedArchived', sessionId: string) => {
      pushNotice({ kind, sessionId, title: titleOf(sessionId) });
      if (currentId === sessionId) {
        try {
          await onArchivedCurrent(sessionId);
        } catch (error) {
          console.warn('[session-archive] 归档当前会话后切换新会话失败', error);
        }
      }
      await refreshQuietly();
    },
    [currentId, onArchivedCurrent, pushNotice, refreshQuietly, titleOf],
  );

  /** 归档单个会话；有活动时转为确认请求，其余错误显示失败提示。 */
  const archive = useCallback(
    async (thread: Pick<ThreadInfo, 'id'>) => {
      /** 当前归档的同步守卫 */
      const sessionId = thread.id;
      if (!beginRowBusy(sessionId)) {
        return;
      }
      try {
        await getDshWorkspacesHostService().archiveSession(sessionId);
        await finishSingleArchive('archived', sessionId);
      } catch (error) {
        /** 活动拒绝携带的未结束工作 */
        const activity = readSessionArchiveActivities(error);
        if (activity !== null) {
          /** 待用户确认的运行中归档请求 */
          const request: SessionArchiveConfirmRequest = {
            sessionId,
            title: titleOf(sessionId),
            activity,
          };
          confirmRequestRef.current = request;
          setConfirmRequest(request);
          setConfirmError(null);
        } else {
          console.warn('[session-archive] 归档失败', error);
          pushNotice({ kind: 'failed' });
        }
      } finally {
        endRowBusy(sessionId);
      }
    },
    [beginRowBusy, endRowBusy, finishSingleArchive, pushNotice, titleOf],
  );

  /** 确认停止并归档当前请求；失败时保留确认框并展示错误。 */
  const confirmArchive = useCallback(async () => {
    /** 当前待确认请求 */
    const request = confirmRequestRef.current;
    if (!request || confirmBusyRef.current) {
      return;
    }
    confirmBusyRef.current = true;
    setConfirmBusy(true);
    setConfirmError(null);
    beginRowBusy(request.sessionId);
    try {
      await getDshWorkspacesHostService().archiveSession(request.sessionId, { stopActivity: true });
      confirmRequestRef.current = null;
      setConfirmRequest(null);
      await finishSingleArchive('stoppedArchived', request.sessionId);
    } catch (error) {
      console.warn('[session-archive] 停止并归档失败', error);
      setConfirmError(sessionArchiveErrorMessage(error, '归档失败，请稍后重试'));
    } finally {
      endRowBusy(request.sessionId);
      confirmBusyRef.current = false;
      setConfirmBusy(false);
    }
  }, [beginRowBusy, endRowBusy, finishSingleArchive]);

  /** 取消当前活动确认；提交期间不允许关闭。 */
  const cancelConfirm = useCallback(() => {
    if (confirmBusyRef.current) {
      return;
    }
    confirmRequestRef.current = null;
    setConfirmRequest(null);
    setConfirmError(null);
  }, []);

  /** 取消归档单个会话；失败提示但不静默。 */
  const unarchive = useCallback(
    async (sessionId: string): Promise<boolean> => {
      if (!beginRowBusy(sessionId)) {
        return false;
      }
      try {
        await getDshWorkspacesHostService().unarchiveSession(sessionId);
        await refreshQuietly();
        return true;
      } catch (error) {
        console.warn('[session-archive] 取消归档失败', error);
        pushNotice({ kind: 'failed' });
        return false;
      } finally {
        endRowBusy(sessionId);
      }
    },
    [beginRowBusy, endRowBusy, pushNotice, refreshQuietly],
  );

  /** 按项目路径归档全部未归档会话；绝不停止任何工作。 */
  const archiveAll = useCallback(
    async (workspacePath: string) => {
      if (archiveAllBusyRef.current) {
        return;
      }
      archiveAllBusyRef.current = true;
      setArchiveAllBusy(true);
      try {
        /** 工作区服务单例 */
        const service = getDshWorkspacesHostService();
        /** 归一化后的项目路径键 */
        const targetKey = normWorkspaceRootKey(workspacePath);
        /** 在快照中匹配登记的工作区 */
        const findWorkspace = () =>
          service.list.getSnapshot().items.find(
            (item) => normWorkspaceRootKey(item.path) === targetKey,
          );
        /** 当前项目登记 */
        let workspace = findWorkspace();
        if (!workspace) {
          await service.refresh().catch(() => undefined);
          workspace = findWorkspace();
        }
        if (!workspace) {
          pushNotice({ kind: 'failed' });
          return;
        }
        /** 本次被归档的会话 id */
        const newlyArchived = await service.archiveAllSessions(workspace.workspaceId);
        pushNotice({ kind: 'bulkArchived', count: newlyArchived.length });
        if (currentId && newlyArchived.includes(currentId)) {
          try {
            await onArchivedCurrent(currentId);
          } catch (error) {
            console.warn('[session-archive] 批量归档当前会话后切换新会话失败', error);
          }
        }
        await refreshQuietly();
      } catch (error) {
        /** 批量活动拒绝中的活跃会话数量 */
        const activeCount = readBulkActiveSessionCount(error);
        if (activeCount !== null) {
          pushNotice({ kind: 'bulkActive', count: activeCount });
        } else {
          console.warn('[session-archive] 批量归档失败', error);
          pushNotice({ kind: 'failed' });
        }
      } finally {
        archiveAllBusyRef.current = false;
        setArchiveAllBusy(false);
      }
    },
    [currentId, onArchivedCurrent, pushNotice, refreshQuietly],
  );

  /** 撤销单条归档；撤销不恢复被停止的工作。 */
  const undoArchive = useCallback(
    async (target: SessionArchiveNoticeState) => {
      if (!target.sessionId) {
        return;
      }
      if (await unarchive(target.sessionId)) {
        setNotice(null);
      }
    },
    [unarchive],
  );

  /** 关闭当前提示。 */
  const dismissNotice = useCallback(() => {
    setNotice(null);
  }, []);

  /** 从提示切到显示归档筛选。 */
  const showArchivedFromNotice = useCallback(() => {
    onFilterShowArchived();
    setNotice(null);
  }, [onFilterShowArchived]);

  /** 归档行点击时显示中性说明提示。 */
  const notifyArchivedNotOpenable = useCallback(() => {
    pushNotice({ kind: 'archivedNotOpenable' });
  }, [pushNotice]);

  return useMemo(
    () => ({
      busyIds,
      archiveAllBusy,
      confirmBusy,
      confirmRequest,
      confirmError,
      notice,
      archive,
      unarchive,
      archiveAll,
      confirmArchive,
      cancelConfirm,
      dismissNotice,
      undoArchive,
      showArchivedFromNotice,
      notifyArchivedNotOpenable,
    }),
    [
      archive,
      archiveAll,
      archiveAllBusy,
      busyIds,
      cancelConfirm,
      confirmArchive,
      confirmBusy,
      confirmError,
      confirmRequest,
      dismissNotice,
      notice,
      notifyArchivedNotOpenable,
      showArchivedFromNotice,
      undoArchive,
      unarchive,
    ],
  );
}
