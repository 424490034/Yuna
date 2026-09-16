// info 工具审批 Composer 覆盖层 Hook
// info 消费 useAiChat 的 pendingApprovals，生成 ComposerOverride[]
// info 覆盖层在 ComposerCore 中替换主 Inputbar，审批完成自动恢复

import { useMemo } from 'react';

import { PermissionRequestComposer } from './components/PermissionRequestComposer';
import {
  AskUserQuestionComposer,
  type PendingQuestionInfo,
} from './components/AskUserQuestionComposer';
import type { ComposerOverride } from './ComposerContext';
import type { PendingApproval } from '../../../hooks/useAiChat';

// info Hook 选项类型
export interface ToolApprovalComposerOverridesOptions {
  // info 待审批列表（独立模式无 chat 注入时可能为 undefined，内部按空列表兜底）
  pendingApprovals?: PendingApproval[];
  // info 同意审批
  approveApproval: (approvalId: string, updatedInput?: Record<string, unknown>) => void;
  // info 拒绝审批
  denyApproval: (approvalId: string) => void;
  // info 会话级自动审批开关状态（可选，未接入时复选框不展示切换效果）
  sessionAutoApprove?: boolean;
  // info 切换会话级自动审批开关
  onToggleSessionAutoApprove?: (checked: boolean) => void;
}

// info 提取 askUserQuestion 工具的全部问题与选项
// info 工具 schema 为 { questions: [{ question, header, options: [{ label }] }] }
// info 支持 1-4 个问题，逐项映射为 PendingQuestionInfo
function extractAskQuestions(approval: PendingApproval): PendingQuestionInfo[] {
  const questions = (approval.toolArgs?.questions as
    | Array<{ header?: string; question?: string; options?: Array<{ label?: string }> }>
    | undefined) ?? [];
  return questions.map((q) => ({
    header: q.header,
    question: q.question ?? '',
    answers: (q.options ?? [])
      .map((o) => o.label)
      .filter((label): label is string => typeof label === 'string'),
  }));
}

// info 解析工具所属服务器名称
// info MCP 工具命名 mcp__{server}__{tool}，解析出服务器名；其余视为内置工具
function resolveServerName(toolName: string, serverName?: string): string {
  if (serverName) return serverName;
  const match = /^mcp__(.+?)__(.+)$/.exec(toolName);
  return match ? match[1] : '内置工具';
}

// info 创建工具审批 Composer 覆盖层
export function useToolApprovalComposerOverrides({
  pendingApprovals,
  approveApproval,
  denyApproval,
  sessionAutoApprove,
  onToggleSessionAutoApprove,
}: ToolApprovalComposerOverridesOptions): readonly ComposerOverride[] {
  return useMemo(() => {
    // info 独立模式（chatId，无 chat 注入）下解构自空对象兜底的 pendingApprovals 为 undefined：
    // info 审批覆盖层仅桥接模式消费，按空列表兜底防整页崩溃（edge/终端等独立模式窗口白屏）
    if (!pendingApprovals?.length) return [];

    const overrides: ComposerOverride[] = pendingApprovals.map((approval) => {
      const isAskUserQuestion = approval.toolName === 'askUserQuestion';

      if (isAskUserQuestion) {
        const pendingQuestions = extractAskQuestions(approval);
        return {
          id: `tool-approval:${approval.approvalId}`,
          priority: 100,
          render: () => (
            <AskUserQuestionComposer
              pendingQuestions={pendingQuestions}
              onSubmitAll={(answerDrafts) => {
                // info 分步问答完成后一次性提交：答案草稿为「选项文本 或 其他自定义文本」
                // info 后端 buildContinueMessageFromDecision 按索引解析选项文本，无法解析时回显原值（支持 1-4 个问题）
                const answers: Record<string, string> = {};
                Object.entries(answerDrafts).forEach(([key, answerLabel]) => {
                  const questionIndex = Number(key);
                  const optionIndex = pendingQuestions[questionIndex]?.answers.findIndex(
                    (label) => label === answerLabel,
                  ) ?? -1;
                  // info 同时回传 questions（原始问题）与 answers（用户选择）
                  // info 后端 buildContinueMessage(decisions) 需要从 updatedInput.questions 读取问题文本，
                  // info 否则 continueConversation 路径下用户答案会丢失（SSE 路径从 toolArgs 读取不受影响）
                  answers[`question_${questionIndex}`] = String(
                    optionIndex >= 0 ? optionIndex : answerLabel,
                  );
                });
                approveApproval(approval.approvalId, {
                  questions: approval.toolArgs?.questions,
                  answers,
                });
              }}
              onCancel={() => {
                // info 用户取消：整体拒绝本次提问工具，AI 收到取消消息后可自行推进
                denyApproval(approval.approvalId);
              }}
            />
          ),
        };
      }

      return {
        id: `tool-approval:${approval.approvalId}`,
        priority: 90,
        render: () => (
          <PermissionRequestComposer
            pendingApproval={{
              toolName: approval.toolName,
              toolCallId: approval.toolCallId,
              serverName: resolveServerName(approval.toolName, approval.serverName),
              toolArgs: approval.toolArgs,
            }}
            sessionAutoApprove={sessionAutoApprove}
            onSessionAutoApproveChange={onToggleSessionAutoApprove}
            onRespond={async (_toolCallId, action) => {
              if (action === 'approve') {
                await approveApproval(approval.approvalId);
              } else {
                await denyApproval(approval.approvalId);
              }
            }}
          />
        ),
      };
    });

    return overrides;
  }, [
    pendingApprovals,
    approveApproval,
    denyApproval,
    sessionAutoApprove,
    onToggleSessionAutoApprove,
  ]);
}