// info 输入 worker 传输层：JSON 行协议发送、stdout 分帧与未完成请求管理
// info 单次请求独立超时；进程退出时统一拒绝，避免悬挂 Promise

import type { InputWorkerProcess } from './inputSupervisorTypes';
import type { WireInputAction } from './inputWire';

/** worker 响应载荷 */
export interface WorkerResponse {
  id?: string;
  ok?: boolean;
  code?: string;
  reason?: string;
  result?: {
    kind?: string;
    characters?: number;
    x?: number;
    y?: number;
  };
}

/** 未完成请求 */
interface PendingRequest {
  resolve: (response: WorkerResponse) => void;
  reject: (error: unknown) => void;
  timer: ReturnType<typeof setTimeout>;
}

/** 输入 worker 传输通道 */
export class InputWorkerChannel {
  /** 当前进程 */
  readonly #process: InputWorkerProcess;

  /** 输出缓冲 */
  #buffer = '';

  /** 请求序号 */
  #sequence = 0;

  /** 未完成请求 */
  readonly #pending = new Map<string, PendingRequest>();

  constructor(process: InputWorkerProcess) {
    this.#process = process;
    process.onStdout((chunk) => this.#onStdout(chunk));
  }

  /** 发送动作并等待响应（ok=false 也原样返回，由上层转错误） */
  request(
    action: WireInputAction,
    timeoutMs: number,
  ): Promise<WorkerResponse> {
    const id = `req-${(this.#sequence += 1)}`;
    const payload = `${JSON.stringify({ id, action })}\n`;
    return new Promise<WorkerResponse>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.#pending.delete(id);
        reject(new Error('桌面输入动作超时'));
      }, timeoutMs);
      this.#pending.set(id, { resolve, reject, timer });
      try {
        this.#process.write(payload);
      } catch (error) {
        clearTimeout(timer);
        this.#pending.delete(id);
        reject(error instanceof Error ? error : new Error('桌面输入写入失败'));
      }
    });
  }

  /** 拒绝全部未完成请求 */
  rejectAll(error: Error): void {
    for (const [id, pending] of this.#pending) {
      clearTimeout(pending.timer);
      this.#pending.delete(id);
      pending.reject(error);
    }
  }

  /** 处理 stdout 分帧 */
  #onStdout(chunk: string): void {
    this.#buffer += chunk;
    for (;;) {
      const index = this.#buffer.indexOf('\n');
      if (index < 0) {
        return;
      }
      const line = this.#buffer.slice(0, index).trim();
      this.#buffer = this.#buffer.slice(index + 1);
      if (line === '') {
        continue;
      }
      let response: WorkerResponse;
      try {
        response = JSON.parse(line) as WorkerResponse;
      } catch {
        continue;
      }
      if (!response.id) {
        continue;
      }
      const pending = this.#pending.get(response.id);
      if (!pending) {
        continue;
      }
      this.#pending.delete(response.id);
      clearTimeout(pending.timer);
      pending.resolve(response);
    }
  }
}
