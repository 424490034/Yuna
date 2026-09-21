// info 工具权限请求 Composer 组件
// info 在 Composer 覆盖层中替换主 Inputbar，展示工具审批 UI
// info 布局沿用 AskUserQuestionComposer 分步问答卡片：卡片容器 + 头部 + 参数内容 + 右下角操作按钮

import React, { useState } from 'react';
import { Button, Checkbox, Typography } from 'antd';
import styled from 'styled-components';

// info 根容器卡片（背景使用主题卡片色）
const Wrapper = styled.div`
  padding: 16px;
  border-radius: 12px;
  border: 0.5px solid var(--border-color, hsl(220 15% 80%));
  background: var(--card, #ffffff);
`;

// info 审批标题
const ApprovalTitle = styled(Typography.Text)`
  display: block;
  margin-bottom: 4px;
  font-size: 14px;
  line-height: 20px;
  color: var(--card-foreground, hsl(220 15% 15%));
`;

// info 审批副标题（工具名与服务器）
const ApprovalSubtitle = styled(Typography.Text)`
  display: block;
  margin-bottom: 12px;
  font-size: 12px;
  line-height: 18px;
  color: var(--text-tertiary, hsl(220 10% 65%));
`;

// info 参数列表容器
const ArgsList = styled.div`
  display: flex;
  flex-direction: column;
  gap: 4px;
  margin-bottom: 14px;
`;

// info 参数行
const ArgsRow = styled.div`
  display: flex;
  gap: 8px;
  padding: 6px 10px;
  border-radius: 6px;
  background: var(--muted, hsl(220 15% 94%));
  font-size: 12px;
  line-height: 18px;
`;

// info 参数名
const ArgsKey = styled.span`
  flex-shrink: 0;
  max-width: 40%;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-weight: 500;
  color: var(--text-secondary, hsl(220 15% 30%));
`;

// info 参数值
const ArgsValue = styled.pre`
  flex: 1;
  min-width: 0;
  margin: 0;
  white-space: pre-wrap;
  word-break: break-word;
  color: var(--card-foreground, hsl(220 15% 15%));
  font-family: inherit;
`;

// info 底部操作行：右下角按钮组
const FooterRow = styled.div`
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 8px;
`;

// info 自动审批复选框（字号与审批卡片小号文案一致）
const AutoApproveCheckbox = styled(Checkbox)`
  margin-right: 4px;
  font-size: 12px;
  color: var(--text-secondary, hsl(220 15% 30%));
`;

// info 待审批工具信息
export interface PendingApprovalInfo {
  toolName: string;
  toolCallId: string;
  serverName: string;
  // info 工具参数（审批内容）
  toolArgs?: Record<string, unknown>;
}

// info PermissionRequestComposer 属性
interface PermissionRequestComposerProps {
  pendingApproval: PendingApprovalInfo | null;
  // info 返回 Promise，审批成功后组件由父级移除，失败时组件保留可重试
  onRespond: (
    toolCallId: string,
    action: 'approve' | 'deny',
  ) => Promise<unknown>;
  // info 会话级自动审批开关状态（受控，状态存于会话级 Hook）
  sessionAutoApprove?: boolean;
  // info 切换会话级自动审批开关
  onSessionAutoApproveChange?: (checked: boolean) => void;
}

// info 将参数值格式化为可读文本（对象/数组 JSON 序列化）
function formatArgValue(value: unknown): string {
  if (value === null) return 'null';
  if (value === undefined) return '';
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'boolean') {
    return String(value);
  }
  try {
    return JSON.stringify(value, null, 2);
  } catch {
    return String(value);
  }
}

export const PermissionRequestComposer: React.FC<
  PermissionRequestComposerProps
> = ({
  pendingApproval,
  onRespond,
  sessionAutoApprove = false,
  onSessionAutoApproveChange,
}) => {
  // info 审批提交中的 loading 状态（防止重复点击）
  const [responding, setResponding] = useState(false);

  if (!pendingApproval) return null;

  // info 参数条目（扁平化首层，嵌套值 JSON 展示）
  const argsEntries = Object.entries(pendingApproval.toolArgs ?? {});

  // info 处理审批响应：置 loading 后发起，成功由父级卸载，失败复位可重试
  const handleRespond = (action: 'approve' | 'deny'): void => {
    setResponding(true);
    onRespond(pendingApproval.toolCallId, action).finally(() => {
      setResponding(false);
    });
  };

  return (
    <Wrapper>
      <ApprovalTitle strong>工具调用审批</ApprovalTitle>
      <ApprovalSubtitle>
        工具「{pendingApproval.toolName}」（{pendingApproval.serverName}
        ）请求执行权限
      </ApprovalSubtitle>
      {argsEntries.length > 0 && (
        <ArgsList>
          {argsEntries.map(([key, value]) => (
            <ArgsRow key={key}>
              <ArgsKey title={key}>{key}</ArgsKey>
              <ArgsValue>{formatArgValue(value)}</ArgsValue>
            </ArgsRow>
          ))}
        </ArgsList>
      )}
      <FooterRow>
        {/* info 自动审批开启后拒绝按钮置灰，与"后续默认自动通过"语义保持一致 */}
        <Button
          size="small"
          disabled={responding || sessionAutoApprove}
          onClick={() => handleRespond('deny')}
        >
          拒绝执行 ESC
        </Button>
        {/* info 自动审批复选框：勾选后本次会话后续审批默认自动通过 */}
        <AutoApproveCheckbox
          checked={sessionAutoApprove}
          disabled={responding}
          onChange={(e) => onSessionAutoApproveChange?.(e.target.checked)}
        >
          自动审批
        </AutoApproveCheckbox>
        <Button
          type="primary"
          size="small"
          loading={responding}
          disabled={responding}
          onClick={() => handleRespond('approve')}
        >
          允许执行 ↵
        </Button>
      </FooterRow>
    </Wrapper>
  );
};
