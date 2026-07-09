/**
 * Agent绑定对话框组件
 * 从Agent列表选择Agent并绑定到角色
 */
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Modal } from '../../../../../components/Modal';
import { Form, Select, Switch, Input } from 'antd';
import { useAgentBind } from '../../../apis';
import { useAgentList } from '../../../apis/agent';
import { useMessage } from '../../../../../hooks/useMessage';
import { useRoleStore } from '../stores/roleStore';
import type { BindAgentParams } from '../types/role';

/* Agent绑定对话框组件 */
export const AgentBindDialog: React.FC<{ roomId: string }> = ({ roomId }) => {
  /* Store */
  const isAgentBindDialogVisible = useRoleStore((s) => s.isAgentBindDialogVisible);
  const hideAgentBindDialog = useRoleStore((s) => s.hideAgentBindDialog);
  const roles = useRoleStore((s) => s.roles);
  const bindings = useRoleStore((s) => s.bindings);
  const addBinding = useRoleStore((s) => s.addBinding);

  /* API */
  const [, agentBindFetch] = useAgentBind();
  /* Agent列表API（自动触发） */
  const [agentListRes] = useAgentList();
  /* 消息提示 */
  const { warning } = useMessage();

  /* 表单 */
  const [form] = Form.useForm();
  const [confirmLoading, setConfirmLoading] = useState(false);

  /* 已绑定的Agent ID集合（用于过滤已绑定Agent） */
  const boundAgentIds = useMemo(
    () => new Set(bindings.filter((b) => b.roomId === roomId).map((b) => b.agentId)),
    [bindings, roomId],
  );

  /* Agent选项（过滤已绑定Agent） */
  const agentOptions = useMemo(() => {
    const agents = agentListRes.data?.agents ?? [];
    return agents
      .filter((a) => !boundAgentIds.has(a.id))
      .map((a) => ({
        value: a.id,
        label: `${a.name} (${a.modelDisplay})`,
      }));
  }, [agentListRes.data, boundAgentIds]);

  /* 角色选项 */
  const roleOptions = useMemo(
    () => roles.map((r) => ({
      value: r.id,
      label: `${r.icon ?? '👤'} ${r.name}`,
    })),
    [roles],
  );

  /* 对话框打开时重置表单 */
  useEffect(() => {
    if (isAgentBindDialogVisible) {
      form.resetFields();
    }
  }, [isAgentBindDialogVisible, form]);

  /* 表单提交 */
  const handleFinish = useCallback(async (values: {
    agentId: string;
    roleId: string;
    isCoordinator: boolean;
    customSystemPrompt: string;
  }) => {
    setConfirmLoading(true);
    try {
      /* 从Agent列表中查找选中Agent的名称 */
      const agents = agentListRes.data?.agents ?? [];
      const selectedAgent = agents.find((a) => a.id === values.agentId);
      const params: BindAgentParams = {
        roomId,
        agentId: values.agentId,
        agentName: selectedAgent?.name ?? values.agentId,
        roleId: values.roleId,
        isCoordinator: values.isCoordinator,
        customSystemPrompt: values.customSystemPrompt || null,
      };
      const result = await agentBindFetch({ data: params });
      if (result?.data?.success && result.data.data) {
        addBinding(result.data.data);
      }
      /* SOUL.md写入失败时提示用户 */
      if (result?.data?.error?.code === 'SOUL_MD_WRITE_FAILED') {
        warning(result.data.error.message);
      }
      hideAgentBindDialog();
      form.resetFields();
    } finally {
      setConfirmLoading(false);
    }
  }, [roomId, agentListRes.data, agentBindFetch, addBinding, hideAgentBindDialog, form, warning]);

  /* 取消 */
  const handleCancel = useCallback(() => {
    hideAgentBindDialog();
    form.resetFields();
  }, [hideAgentBindDialog, form]);

  return (
    <Modal
      open={isAgentBindDialogVisible}
      title="绑定 Agent"
      onCancel={handleCancel}
      confirmLoading={confirmLoading}
      onOk={() => form.submit()}
      okText="确认绑定"
      cancelText="取消"
    >
      <Form form={form} onFinish={handleFinish} layout="vertical">
        {/* 选择Agent */}
        <Form.Item
          name="agentId"
          label="选择 Agent"
          rules={[{ required: true, message: '请选择Agent' }]}
        >
          <Select
            placeholder="选择可用Agent..."
            options={agentOptions}
            showSearch
            filterOption={(input, option) =>
              (option?.label as string)?.toLowerCase().includes(input.toLowerCase())
            }
            notFoundContent="暂无可用Agent，请先创建Agent"
          />
        </Form.Item>

        {/* 绑定角色 */}
        <Form.Item
          name="roleId"
          label="绑定角色"
          rules={[{ required: true, message: '请选择角色' }]}
        >
          <Select placeholder="选择角色..." options={roleOptions} />
        </Form.Item>

        {/* 是否为协调者 */}
        <Form.Item name="isCoordinator" label="设为协调者" valuePropName="checked">
          <Switch />
        </Form.Item>

        {/* 自定义系统提示词 */}
        <Form.Item name="customSystemPrompt" label="自定义系统提示词">
          <Input.TextArea placeholder="覆盖角色默认系统提示词（可选）" rows={3} />
        </Form.Item>
      </Form>
    </Modal>
  );
};
