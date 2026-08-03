// info 工具权限请求 Composer 组件
// info 在 Claude Plan 模式下替换主 Inputbar，展示工具审批 UI

import React from 'react';
import { Button, Space, Typography } from 'antd';

// info 待审批工具信息
export interface PendingApprovalInfo {
  toolName: string;
  toolCallId: string;
  serverName: string;
}

// info PermissionRequestComposer 属性
interface PermissionRequestComposerProps {
  pendingApproval: PendingApprovalInfo | null;
  onRespond: (toolCallId: string, action: 'approve' | 'deny') => void;
}

export const PermissionRequestComposer: React.FC<PermissionRequestComposerProps> = ({
  pendingApproval,
  onRespond,
}) => {
  if (!pendingApproval) return null;

  return (
    <div>
      <Typography.Text>
        Tool {pendingApproval.toolName} from {pendingApproval.serverName} requires approval
      </Typography.Text>
      <Space>
        <Button onClick={() => onRespond(pendingApproval.toolCallId, 'approve')} type="primary">
          Approve
        </Button>
        <Button onClick={() => onRespond(pendingApproval.toolCallId, 'deny')} danger>
          Deny
        </Button>
      </Space>
    </div>
  );
};