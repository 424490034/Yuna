/**
 * CLI 会话管理 Hook
 * 每次执行命令创建新进程
 */
import { useState, useEffect, useCallback, useRef } from 'react';
import { IpcMainKey } from '../../../../../main/consts';
import type {
  CliOutputEvent,
  CliExitEvent,
  OpenClawEnvStatus,
} from '../types/cli-terminal';

/** 会话状态 */
export type SessionStatus = 'idle' | 'active' | 'exited';

/** 输出行 */
export interface OutputLine {
  /** 唯一标识 */
  id: string;
  /** 输出类型 */
  type: 'stdout' | 'stderr' | 'input';
  /** 内容 */
  content: string;
  /** 时间戳 */
  timestamp: number;
}

/** Hook 返回值 */
interface UseCliSessionReturn {
  /** 会话 ID */
  sessionId: string | null;
  /** 会话状态 */
  status: SessionStatus;
  /** 输出行列表 */
  outputLines: OutputLine[];
  /** 创建会话 */
  createSession: () => void;
  /** 销毁会话 */
  destroySession: () => void;
  /** 发送输入 */
  sendInput: (input: string) => void;
  /** 清空输出 */
  clearOutput: () => void;
}

/** 生成唯一 ID */
function generateId(): string {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

/**
 * CLI 会话管理 Hook
 * @param envStatus 环境状态
 */
export function useCliSession(
  envStatus: OpenClawEnvStatus,
): UseCliSessionReturn {
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [status, setStatus] = useState<SessionStatus>('idle');
  const [outputLines, setOutputLines] = useState<OutputLine[]>([]);
  const unsubscribeRef = useRef<(() => void) | null>(null);
  const unsubscribeExitRef = useRef<(() => void) | null>(null);

  /** 创建会话（虚拟会话，不需要后端创建） */
  const createSession = useCallback(() => {
    if (!envStatus.available) {
      setOutputLines([
        {
          id: generateId(),
          type: 'stderr',
          content: '错误: OpenClaw 环境不可用\n',
          timestamp: Date.now(),
        },
      ]);
      return;
    }

    const id = generateId();
    setSessionId(id);
    setStatus('active');
    setOutputLines([
      {
        id: generateId(),
        type: 'stdout',
        content: `OpenClaw CLI v${envStatus.version} 已就绪\n`,
        timestamp: Date.now(),
      },
      {
        id: generateId(),
        type: 'stdout',
        content: '输入命令执行，如: config list\n\n',
        timestamp: Date.now(),
      },
    ]);
  }, [envStatus]);

  /** 销毁会话 */
  const destroySession = useCallback(() => {
    if (sessionId) {
      window.electron?.ipcRenderer.sendMessage(
        IpcMainKey.OpenClawCliSessionDestroy,
        [sessionId],
      );
      setSessionId(null);
      setStatus('idle');
    }
  }, [sessionId]);

  /** 发送输入（执行命令） */
  const sendInput = useCallback(
    (input: string) => {
      if (!sessionId || status !== 'active') {
        return;
      }

      // 显示输入内容
      setOutputLines((prev) => [
        ...prev,
        {
          id: generateId(),
          type: 'input',
          content: `$ openclaw ${input}\n`,
          timestamp: Date.now(),
        },
      ]);

      // 通过 IPC 发送命令到后端执行
      window.electron?.ipcRenderer.sendMessage(
        IpcMainKey.OpenClawCliSessionInput,
        [{ sessionId, command: input }],
      );
    },
    [sessionId, status],
  );

  /** 清空输出 */
  const clearOutput = useCallback(() => {
    setOutputLines([]);
  }, []);

  /** 监听输出事件 */
  useEffect(() => {
    if (!sessionId) return;

    /** 处理输出事件 */
    const handleOutput = (data: CliOutputEvent) => {
      if (data.sessionId !== sessionId) return;

      setOutputLines((prev) => [
        ...prev,
        {
          id: generateId(),
          type: data.type,
          content: data.content,
          timestamp: Date.now(),
        },
      ]);
    };

    /** 处理退出事件 */
    const handleExit = (data: CliExitEvent) => {
      if (data.sessionId !== sessionId) return;

      setStatus('active');
      setOutputLines((prev) => [
        ...prev,
        {
          id: generateId(),
          type: 'stdout',
          content: '\n',
          timestamp: Date.now(),
        },
      ]);
    };

    // 订阅事件
    const unsubOutput = window.electron?.ipcRenderer.on(
      IpcMainKey.OpenClawCliSessionOutput,
      handleOutput,
    );
    const unsubExit = window.electron?.ipcRenderer.on(
      IpcMainKey.OpenClawCliSessionExit,
      handleExit,
    );

    unsubscribeRef.current = unsubOutput ?? null;
    unsubscribeExitRef.current = unsubExit ?? null;

    return () => {
      if (unsubscribeRef.current) {
        unsubscribeRef.current();
      }
      if (unsubscribeExitRef.current) {
        unsubscribeExitRef.current();
      }
    };
  }, [sessionId]);

  /** 组件卸载时销毁会话 */
  useEffect(() => {
    return () => {
      if (sessionId) {
        window.electron?.ipcRenderer.sendMessage(
          IpcMainKey.OpenClawCliSessionDestroy,
          [sessionId],
        );
      }
    };
  }, [sessionId]);

  return {
    sessionId,
    status,
    outputLines,
    createSession,
    destroySession,
    sendInput,
    clearOutput,
  };
}