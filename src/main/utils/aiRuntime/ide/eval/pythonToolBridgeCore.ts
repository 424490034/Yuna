// Python 工具调用
export interface PythonToolCall {
  // 调用标识
  callId: string;
  // 工具名称
  name: string;
  // 工具参数
  args: Record<string, unknown>;
  // 取消信号
  signal: AbortSignal;
}

// Python 工具处理函数
export type PythonToolHandler = (call: PythonToolCall) => Promise<unknown>;

// Python prelude 调用
export interface PythonPreludeCall {
  // 命名空间
  namespace: string;
  // 调用参数
  parameters: unknown;
  // 取消信号
  signal: AbortSignal;
}

// Python prelude 处理函数，返回语言侧统一响应
export type PythonPreludeHandler = (call: PythonPreludeCall) => Promise<unknown>;

// Python 工具调用帧
export interface PythonToolFrame {
  // 帧类型
  type?: string;
  // 调用标识
  callId?: string;
  // 工具名称
  name?: string;
  // 工具参数
  args?: unknown;
}

// 工具帧处理器
export type PythonToolFrameHandler = (frame: PythonToolFrame) => void;

// 判断值是否为普通对象
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

// 创建工具帧处理器，把调用转发给宿主并回写结果
export function createPythonToolFrameHandler(params: {
  // 获取当前工具处理函数
  getHandler: () => PythonToolHandler | undefined;
  // 回写协议帧
  write: (payload: unknown) => void;
  // 取消信号
  signal: AbortSignal;
}): PythonToolFrameHandler {
  return (frame) => {
    const callId = typeof frame.callId === 'string' ? frame.callId : '';
    const name = typeof frame.name === 'string' ? frame.name : '';
    const args = isRecord(frame.args) ? frame.args : {};
    if (!callId || !name) {
      return;
    }
    // 安全回写结果，序列化失败时回退为错误帧
    const writeResult = (payload: unknown): void => {
      try {
        params.write(payload);
      } catch {
        try {
          params.write({
            type: 'tool-result',
            callId,
            ok: false,
            code: 'serialization-error',
            error: '工具结果无法序列化',
          });
        } catch {
          // 进程已退出时忽略回写失败
        }
      }
    };

    const handler = params.getHandler();
    if (!handler) {
      writeResult({
        type: 'tool-result',
        callId,
        ok: false,
        code: 'tool-bridge-unavailable',
        error: '宿主未启用工具桥',
      });
      return;
    }
    void handler({ callId, name, args, signal: params.signal }).then(
      (value) => writeResult({ type: 'tool-result', callId, ok: true, value }),
      (error: unknown) =>
        writeResult({
          type: 'tool-result',
          callId,
          ok: false,
          code: 'handler-error',
          error: error instanceof Error ? error.message : String(error),
        }),
    );
  };
}

// 创建 prelude 帧处理器，把命名空间调用转发给宿主并回写结果
export function createPythonPreludeFrameHandler(params: {
  // 获取当前 prelude 处理函数
  getHandler: () => PythonPreludeHandler | undefined;
  // 回写协议帧
  write: (payload: unknown) => void;
  // 取消信号
  signal: AbortSignal;
}): PythonToolFrameHandler {
  return (frame) => {
    const callId = typeof frame.callId === 'string' ? frame.callId : '';
    const args = isRecord(frame.args) ? frame.args : {};
    const namespace = typeof args.namespace === 'string' ? args.namespace : '';
    if (!callId || !namespace) {
      return;
    }
    // 安全回写结果，序列化失败时回退为错误帧
    const writeResult = (payload: unknown): void => {
      try {
        params.write(payload);
      } catch {
        try {
          params.write({
            type: 'tool-result',
            callId,
            ok: false,
            code: 'serialization-error',
            error: 'prelude 结果无法序列化',
          });
        } catch {
          // 进程已退出时忽略回写失败
        }
      }
    };

    const handler = params.getHandler();
    if (!handler) {
      writeResult({
        type: 'tool-result',
        callId,
        ok: false,
        code: 'prelude-bridge-unavailable',
        error: '宿主未启用 prelude 桥',
      });
      return;
    }
    void handler({ namespace, parameters: args.parameters, signal: params.signal }).then(
      (value) => writeResult({ type: 'tool-result', callId, ok: true, value }),
      (error: unknown) =>
        writeResult({
          type: 'tool-result',
          callId,
          ok: false,
          code: 'prelude-error',
          error: error instanceof Error ? error.message : String(error),
        }),
    );
  };
}
