/**
 * 添加成员对话框组件
 * 选择角色并绑定Agent，添加到指定房间
 * Agent列表从OpenClaw已有Agent中获取
 */
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Modal } from '../../../../../components/Modal';
import { Form, Select } from 'antd';
import { useMemberStore } from '../stores/memberStore';
import { ROLE_TYPE_CONFIG } from '../types/member';
import type { MemberRoleType } from '../types/member';
import { NodeIPCServerUrl } from '../../../../../consts/request';
import { request } from '../../../../../utils/request';
import type { AgentSummary, AgentsSnapshot } from '../../../types/agent';

/* 角色选项 */
const ROLE_OPTIONS = Object.entries(ROLE_TYPE_CONFIG).map(([key, config]) => ({
  value: key,
  label: `${config.icon} ${config.label}`,
}));

/* 添加成员对话框Props */
interface AddMemberDialogProps {
  /* 房间ID */
  roomId: string;
}

/* 添加成员对话框组件 */
export const AddMemberDialog: React.FC<AddMemberDialogProps> = ({ roomId }) => {
  /* Store状态 */
  const isAddMemberDialogVisible = useMemberStore(
    (s) => s.isAddMemberDialogVisible,
  );
  const hideAddMemberDialog = useMemberStore((s) => s.hideAddMemberDialog);
  const addMember = useMemberStore((s) => s.addMember);

  /* 表单实例 */
  const [form] = Form.useForm();

  /* 加载状态 */
  const [confirmLoading, setConfirmLoading] = useState(false);

  /* Agent列表 */
  const [agentOptions, setAgentOptions] = useState<
    Array<{ value: string; label: string }>
  >([]);
  const [agentListLoading, setAgentListLoading] = useState(false);

  /* 用ref保存setter避免useEffect依赖函数引用 */
  const setAgentOptionsRef = useRef(setAgentOptions);
  setAgentOptionsRef.current = setAgentOptions;
  const setAgentListLoadingRef = useRef(setAgentListLoading);
  setAgentListLoadingRef.current = setAgentListLoading;

  /* 弹窗打开时加载Agent列表 */
  useEffect(() => {
    if (!isAddMemberDialogVisible) return;
    setAgentListLoadingRef.current(true);
    request
      .get<AgentsSnapshot & { success?: boolean }>(
        NodeIPCServerUrl.OpenClawAgentsList,
      )
      .then((res) => {
        const data = res.data;
        if (data?.agents) {
          setAgentOptionsRef.current(
            data.agents.map((agent: AgentSummary) => ({
              value: agent.id,
              label: `${agent.name}${agent.isDefault ? ' (默认)' : ''}`,
            })),
          );
        }
      })
      .catch(() => {
        setAgentOptionsRef.current([]);
      })
      .finally(() => {
        setAgentListLoadingRef.current(false);
      });
  }, [isAddMemberDialogVisible]);

  /* 表单提交 */
  const handleFinish = useCallback(
    async (values: { roleId: string; agentId?: string }) => {
      setConfirmLoading(true);
      try {
        const roleType = values.roleId.split('_')[0] as MemberRoleType;
        const roleConfig = ROLE_TYPE_CONFIG[roleType] ?? ROLE_TYPE_CONFIG.user;
        /* 调用API添加成员 */
        const result = await request.post<{
          success?: boolean;
          error?: { message?: string };
          data?: { updatedMember?: Parameters<typeof addMember>[0] };
        }>(NodeIPCServerUrl.OpenClawGroupChatMemberAdd, {
          roomId,
          roleId: values.roleId,
          agentId: values.agentId ?? null,
        });
        const resData = result.data;
        /* 如果API返回了成员数据，更新Store */
        if (resData?.success && resData.data?.updatedMember) {
          addMember(resData.data.updatedMember);
        } else if (resData?.success) {
          /* 如果API没有返回成员数据，手动构建 */
          const now = Date.now();
          addMember({
            id: values.roleId,
            roleId: values.roleId,
            displayName: roleConfig.label,
            avatar: roleConfig.icon,
            roleType,
            agentId: values.agentId ?? null,
            isUser: false,
            joinedAt: now,
            status: {
              roleId: values.roleId,
              onlineStatus: 'unregistered',
              lastStatusChangeAt: now,
              lastActiveAt: now,
              statusMessage: null,
              changeReason: 'manual',
            },
            capabilityTags: [],
            responsibility: '',
            colorCode: roleConfig.color,
            isAdmin: false,
            isMuted: false,
          });
        }
        hideAddMemberDialog();
        form.resetFields();
      } finally {
        setConfirmLoading(false);
      }
    },
    [roomId, addMember, hideAddMemberDialog, form],
  );

  /* 取消 */
  const handleCancel = useCallback(() => {
    hideAddMemberDialog();
    form.resetFields();
  }, [hideAddMemberDialog, form]);

  return (
    <Modal
      open={isAddMemberDialogVisible}
      title="添加成员"
      onCancel={handleCancel}
      confirmLoading={confirmLoading}
      onOk={() => form.submit()}
      okText="确认添加"
      cancelText="取消"
    >
      <Form form={form} onFinish={handleFinish} layout="vertical">
        {/* 角色选择 */}
        <Form.Item
          name="roleId"
          label="选择角色"
          rules={[{ required: true, message: '请选择角色' }]}
        >
          <Select placeholder="选择要添加的角色..." options={ROLE_OPTIONS} />
        </Form.Item>

        {/* Agent绑定 */}
        <Form.Item name="agentId" label="绑定 Agent">
          <Select
            placeholder="选择要绑定的 Agent（可选）"
            options={agentOptions}
            loading={agentListLoading}
            allowClear
            showSearch
            filterOption={(input, option) =>
              (option?.label as string)
                ?.toLowerCase()
                .includes(input.toLowerCase())
            }
          />
        </Form.Item>
      </Form>
    </Modal>
  );
};
