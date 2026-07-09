/**
 * 角色变更对话框组件
 * 变更成员的角色类型
 */
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Modal } from '../../../../../components/Modal';
import { Form, Select } from 'antd';
import { useMemberChangeRole } from '../../../apis';
import { useMemberStore } from '../stores/memberStore';
import { ROLE_TYPE_CONFIG } from '../types/member';
import type { MemberRoleType } from '../types/member';

/* 角色选项 */
const ROLE_OPTIONS = Object.entries(ROLE_TYPE_CONFIG).map(([key, config]) => ({
  value: key,
  label: `${config.icon} ${config.label}`,
}));

/* 角色变更对话框Props */
interface RoleChangeDialogProps {
  /* 房间ID */
  roomId: string;
}

/* 角色变更对话框组件 */
export const RoleChangeDialog: React.FC<RoleChangeDialogProps> = ({ roomId }) => {
  /* Store状态 */
  const isRoleChangeDialogVisible = useMemberStore((s) => s.isRoleChangeDialogVisible);
  const operatingRoleId = useMemberStore((s) => s.operatingRoleId);
  const hideRoleChangeDialog = useMemberStore((s) => s.hideRoleChangeDialog);
  const members = useMemberStore((s) => s.members);
  const updateMemberInList = useMemberStore((s) => s.updateMemberInList);

  /* API Hook */
  const [, changeRoleFetch] = useMemberChangeRole();

  /* 表单实例 */
  const [form] = Form.useForm();

  /* 加载状态 */
  const [confirmLoading, setConfirmLoading] = useState(false);

  /* 当前成员 */
  const currentMember = useMemo(
    () => members.find((member) => member.roleId === operatingRoleId),
    [members, operatingRoleId],
  );

  /* 弹窗打开时同步表单值，避免 initialValues 动态对象导致重复同步更新 */
  useEffect(() => {
    if (!isRoleChangeDialogVisible) {
      return;
    }
    form.setFieldsValue({
      newRoleType: currentMember?.roleType,
    });
  }, [isRoleChangeDialogVisible, currentMember?.roleType, form]);

  /* 表单提交 */
  const handleFinish = useCallback(async (values: { newRoleType: MemberRoleType }) => {
    if (!operatingRoleId) return;
    setConfirmLoading(true);
    try {
      const result = await changeRoleFetch({
        data: {
          roomId,
          roleId: operatingRoleId,
          newRoleType: values.newRoleType,
        },
      });
      /* 更新本地状态 */
      if (result?.data?.success) {
        const newRoleConfig = ROLE_TYPE_CONFIG[values.newRoleType];
        updateMemberInList(operatingRoleId, {
          roleType: values.newRoleType,
          avatar: newRoleConfig.icon,
          colorCode: newRoleConfig.color,
        });
      }
      hideRoleChangeDialog();
      form.resetFields();
    } finally {
      setConfirmLoading(false);
    }
  }, [operatingRoleId, roomId, changeRoleFetch, updateMemberInList, hideRoleChangeDialog, form]);

  /* 取消 */
  const handleCancel = useCallback(() => {
    hideRoleChangeDialog();
    form.resetFields();
  }, [hideRoleChangeDialog, form]);

  return (
    <Modal
      open={isRoleChangeDialogVisible}
      title={`变更角色 - ${currentMember?.displayName ?? ''}`}
      onCancel={handleCancel}
      confirmLoading={confirmLoading}
      onOk={() => form.submit()}
      okText="确认变更"
      cancelText="取消"
    >
      <Form
        form={form}
        onFinish={handleFinish}
        layout="vertical"
      >
        {/* 新角色类型选择 */}
        <Form.Item
          name="newRoleType"
          label="新角色类型"
          rules={[{ required: true, message: '请选择新角色类型' }]}
        >
          <Select
            placeholder="选择新角色类型..."
            options={ROLE_OPTIONS}
          />
        </Form.Item>
      </Form>
    </Modal>
  );
};
