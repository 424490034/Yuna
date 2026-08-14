// info 工具权限请求 Composer 组件
// info 在 Claude Plan 模式下替换主 Inputbar，展示工具审批 UI
// info 展示工具名称、参数明细与批准/拒绝操作，满足"审批内容可见可操作"要求

import React, { useState } from 'react';
import { Button, Descriptions, Space, Typography } from 'antd';
import styled from 'styled-components';

// info 参数明细表格（上边距）
const ArgsDescriptions = styled(Descriptions)`
  margin-top: 8px;
`;

// info 参数值文本（保留换行）
const ArgText = styled(Typography.Text)`
  white-space: pre-wrap;
  display: block;
`;

// info 操作按钮区（上边距）
const ActionSpace = styled(Space)`
  margin-top: 8px;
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
  onRespond: (toolCallId: string, action: 'approve' | 'deny') => Promise<unknown>;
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

export const PermissionRequestComposer: React.FC<PermissionRequestComposerProps> = ({
  pendingApproval,
  onRespond,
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
    <div>
      <Typography.Title level={5}>工具调用审批</Typography.Title>
      <Typography.Text type="secondary">
        工具「{pendingApproval.toolName}」（{pendingApproval.serverName}）请求执行权限
      </Typography.Text>
      {argsEntries.length > 0 && (
        <ArgsDescriptions column={1} size="small" bordered>
          {argsEntries.map(([key, value]) => (
            <Descriptions.Item key={key} label={key}>
              <ArgText code>{formatArgValue(value)}</ArgText>
            </Descriptions.Item>
          ))}
        </ArgsDescriptions>
      )}
      <ActionSpace>
        <Button
          type="primary"
          loading={responding}
          disabled={responding}
          onClick={() => handleRespond('approve')}
        >
          允许
        </Button>
        <Button
          danger
          loading={responding}
          disabled={responding}
          onClick={() => handleRespond('deny')}
        >
          拒绝
        </Button>
      </ActionSpace>
    </div>
  );
};
