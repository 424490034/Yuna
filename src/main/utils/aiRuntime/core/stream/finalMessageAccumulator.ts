// info P0-D: 结构化 finalMessage 累加器
// info 参考 cherry-studio pipeStreamLoop 的 finalMessage 模式：
// info 在流消费过程中维护一个完整 assistant 消息快照（text + tool-call + reasoning + error）
// info 错误/中止时把已累积的内容 fold 进 finalMessage，避免丢失部分输出
// info 不引入 stream.tee 双消费，单消费者即可满足当前需求

import type { ModelMessage } from 'ai';

// info 累加的 tool-call 信息
export interface AccumulatedToolCall {
  // info 工具名称
  toolName: string;
  // info 调用参数
  args: Record<string, unknown>;
  // info 工具调用 ID（用于关联 tool-result）
  toolCallId?: string;
  // info 调用结果（收到 tool-result 后填充）
  result?: unknown;
}

// info 结构化 finalMessage 快照
export interface FinalMessageSnapshot {
  // info 文本内容
  text: string;
  // info 推理内容（reasoning/thinking）
  reasoning: string;
  // info 工具调用列表
  toolCalls: AccumulatedToolCall[];
  // info 错误信息（流错误/中止时填充）
  error: { message: string; code?: string } | null;
  // info 完成原因
  finishReason?: string;
}

// info FinalMessage 累加器 — 在流消费过程中持续更新
export class FinalMessageAccumulator {
  private text = '';
  private reasoning = '';
  private toolCalls: AccumulatedToolCall[] = [];
  private error: { message: string; code?: string } | null = null;
  private finishReason: string | undefined;

  // info 追加文本增量
  appendText(delta: string): void {
    if (delta) this.text += delta;
  }

  // info 追加推理增量
  appendReasoning(delta: string): void {
    if (delta) this.reasoning += delta;
  }

  // info 记录工具调用（收到 tool-call 时）
  addToolCall(call: AccumulatedToolCall): void {
    this.toolCalls.push(call);
  }

  // info 关联工具结果（收到 tool-result 时按 toolName 匹配最近的同类调用）
  // info 简化匹配策略：若提供 toolCallId 用 ID 匹配，否则按 toolName 匹配最后一个无 result 的项
  setToolResult(toolName: string, result: unknown, toolCallId?: string): void {
    let targetIdx = -1;
    if (toolCallId) {
      targetIdx = this.toolCalls.findIndex(
        (c) => c.toolCallId === toolCallId,
      );
    }
    if (targetIdx < 0) {
      // info 反向查找最近一个同名且无 result 的调用
      for (let i = this.toolCalls.length - 1; i >= 0; i--) {
        if (this.toolCalls[i].toolName === toolName && this.toolCalls[i].result === undefined) {
          targetIdx = i;
          break;
        }
      }
    }
    if (targetIdx >= 0) {
      this.toolCalls[targetIdx].result = result;
    }
  }

  // info 设置错误信息（fold 进 finalMessage）
  setError(message: string, code?: string): void {
    this.error = { message, code };
  }

  // info 设置完成原因
  setFinishReason(reason: string): void {
    this.finishReason = reason;
  }

  // info 获取当前快照
  snapshot(): FinalMessageSnapshot {
    return {
      text: this.text,
      reasoning: this.reasoning,
      toolCalls: this.toolCalls.map((c) => ({ ...c })),
      error: this.error ? { ...this.error } : null,
      finishReason: this.finishReason,
    };
  }

  // info 转换为 AI SDK ModelMessage — 含 error 时把错误信息追加到 content 末尾
  // info 确保 PersistenceListener 在错误场景下也能持久化部分输出
  toModelMessage(): ModelMessage {
    const parts: string[] = [];
    if (this.text) parts.push(this.text);
    if (this.error) {
      parts.push(`\n\n[错误] ${this.error.message}`);
    }
    return {
      role: 'assistant',
      content: parts.join('') || '',
    };
  }

  // info 获取纯文本内容（不含错误信息）
  getText(): string {
    return this.text;
  }
}
