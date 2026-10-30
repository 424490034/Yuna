import { useEffect, useRef, useCallback } from 'react';

// info 终端 AI IPC 请求类型（来自主进程）
interface TerminalAiIpcRequest {
  requestId: string;
  type: 'readOutput' | 'writeCommand' | 'unlock';
  terminalKey: string;
  command?: string;
}

// info 终端 AI IPC 响应类型（发送到主进程）
interface TerminalAiIpcResponse {
  requestId: string;
  success: boolean;
  output?: string;
  error?: string;
}

// info useTerminalIpc Hook 返回值
export interface UseTerminalIpcResult {
  // info 注册 xterm 实例引用（用于读写操作）
  registerTerminal: (
    terminalKey: string,
    xtermInstance: {
      // info 获取终端缓冲区文本
      getOutput: () => string;
      // info 向终端写入命令
      writeCommand: (command: string) => void;
      // info 设置终端输入锁定状态
      setInputLocked: (locked: boolean) => void;
    },
  ) => void;
  // info 注销终端实例
  unregisterTerminal: (terminalKey: string) => void;
  // info 解锁所有已注册终端的输入锁定
  unlockAllTerminals: () => void;
}

// info 终端 AI IPC 通信 Hook
// info 监听主进程的 terminal:ai:request 事件，处理读输出/写命令请求
export function useTerminalIpc(onWriteCommand?: (command: string) => void): UseTerminalIpcResult {
  // info xterm 实例映射（terminalKey → xterm 操作接口）
  const terminalsRef = useRef<
    Map<
      string,
      {
        getOutput: () => string;
        writeCommand: (command: string) => void;
        setInputLocked: (locked: boolean) => void;
      }
    >
  >(new Map());

  // info 注册终端实例
  const registerTerminal = useCallback(
    (
      terminalKey: string,
      xtermInstance: {
        getOutput: () => string;
        writeCommand: (command: string) => void;
        setInputLocked: (locked: boolean) => void;
      },
    ) => {
      terminalsRef.current.set(terminalKey, xtermInstance);
    },
    [],
  );

  // info 注销终端实例
  const unregisterTerminal = useCallback(
    (terminalKey: string) => {
      terminalsRef.current.delete(terminalKey);
    },
    [],
  );

  // info 解锁所有已注册终端的输入锁定
  const unlockAllTerminals = useCallback(() => {
    terminalsRef.current.forEach((terminal) => {
      try {
        terminal.setInputLocked(false);
      } catch {
        // info 忽略已销毁终端的错误
      }
    });
  }, []);

  // info 向主进程发送终端 AI 响应
  const sendResponse = useCallback((response: TerminalAiIpcResponse) => {
    window.electron?.ipcRenderer.sendMessage('terminal:ai:response', [response]);
  }, []);

  // info 监听主进程 IPC 请求
  useEffect(() => {
    // info 处理主进程的终端 AI 操作请求（on 回调仅接收 data，无 event 参数）
    const handleAiRequest = (request: TerminalAiIpcRequest) => {
      const { requestId, type, terminalKey, command } = request;

      // info 按指定 terminalKey 精确匹配，无回退（防止跨终端串扰）
      if (!terminalKey) {
        sendResponse({
          requestId,
          success: false,
          error: '缺少 terminalKey 参数',
        });
        return;
      }

      const terminal = terminalsRef.current.get(terminalKey);

      if (!terminal) {
        sendResponse({
          requestId,
          success: false,
          error: `终端 "${terminalKey}" 未注册`,
        });
        return;
      }

      if (type === 'unlock') {
        // info AI 写入收尾：释放输入锁，恢复用户可输入状态
        try {
          terminal.setInputLocked(false);
        } catch {
          // info 忽略已销毁终端的错误
        }
        return;
      }

      if (type === 'readOutput') {
        // info 读取终端输出
        try {
          const output = terminal.getOutput();
          sendResponse({
            requestId,
            success: true,
            output,
          });
        } catch (error) {
          sendResponse({
            requestId,
            success: false,
            error: error instanceof Error ? error.message : '读取终端输出失败',
          });
        }
      } else if (type === 'writeCommand') {
        // info 写入命令到终端
        // info 允许空字符串通过（用于在 TUI 应用中仅触发回车提交，如 claude 确认对话框）
        // info 仅当 command 参数缺失（undefined）时才视为错误
        if (command === undefined) {
          sendResponse({
            requestId,
            success: false,
            error: '缺少 command 参数',
          });
          return;
        }

        try {
          // info 锁定终端输入
          terminal.setInputLocked(true);

          // info 写入命令
          terminal.writeCommand(command);

          // info 回调通知外部（用于触发输出读取等）
          onWriteCommand?.(command);

          // info 返回成功（命令已写入，输出需额外读取）
          sendResponse({
            requestId,
            success: true,
            output: '命令已写入终端，请使用 readTerminalOutput 读取输出结果',
          });
        } catch (error) {
          // info 解锁终端输入
          terminal.setInputLocked(false);

          sendResponse({
            requestId,
            success: false,
            error: error instanceof Error ? error.message : '写入命令失败',
          });
        }
      }
    };

    // info 使用 window.electron.ipcRenderer.on 注册监听器（返回清理函数）
    const cleanup = window.electron?.ipcRenderer.on('terminal:ai:request', handleAiRequest);

    // info 卸载时取消监听
    return () => {
      if (cleanup) {
        cleanup();
      }
    };
  }, [onWriteCommand, sendResponse]);

  return { registerTerminal, unregisterTerminal, unlockAllTerminals };
}
