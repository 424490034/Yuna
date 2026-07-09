/**
 * 角色编辑对话框组件
 * 创建/编辑角色定义，支持CrewAI三段式（Role/Goal/Backstory）
 */
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Modal } from '../../../../../components/Modal';
import { Form, Input, Select } from 'antd';
import { useRoleCreate, useRoleUpdate } from '../../../apis';
import { useRoleStore } from '../stores/roleStore';
import { CAPABILITY_CONFIG, MODEL_TIER_CONFIG, BUILTIN_ROLE_TEMPLATES } from '../types/role';
import type { RoleCapability, ModelTier, CreateRoleParams } from '../types/role';

/* 能力标签选项 */
const CAPABILITY_OPTIONS = Object.entries(CAPABILITY_CONFIG).map(([key, config]) => ({
  value: key,
  label: `${config.icon} ${config.label}`,
}));

/* 模型层级选项 */
const MODEL_TIER_OPTIONS = Object.entries(MODEL_TIER_CONFIG).map(([key, config]) => ({
  value: key,
  label: `${config.icon} ${config.label}`,
}));

/* 模板选项 */
const TEMPLATE_OPTIONS = [
  { value: '', label: '不使用模板' },
  ...BUILTIN_ROLE_TEMPLATES.map((t) => ({
    value: t.id,
    label: `${t.roleDefinition.icon ?? '👤'} ${t.name}`,
  })),
];

/* 角色编辑对话框组件 */
export const RoleEditorDialog: React.FC = () => {
  /* Store */
  const isRoleEditorVisible = useRoleStore((s) => s.isRoleEditorVisible);
  const editingRoleId = useRoleStore((s) => s.editingRoleId);
  const roles = useRoleStore((s) => s.roles);
  const hideRoleEditor = useRoleStore((s) => s.hideRoleEditor);
  const addRole = useRoleStore((s) => s.addRole);
  const updateRoleInList = useRoleStore((s) => s.updateRoleInList);

  /* API */
  const [, createRoleFetch] = useRoleCreate();
  const [, updateRoleFetch] = useRoleUpdate();

  /* 表单 */
  const [form] = Form.useForm();
  const [confirmLoading, setConfirmLoading] = useState(false);

  /* 当前编辑的角色 */
  const editingRole = useMemo(
    () => roles.find((r) => r.id === editingRoleId),
    [roles, editingRoleId],
  );

  /* 是否为编辑模式 */
  const isEdit = useMemo(() => !!editingRoleId, [editingRoleId]);

  /* 初始化表单值 */
  useEffect(() => {
    if (isRoleEditorVisible && editingRole) {
      form.setFieldsValue({
        name: editingRole.name,
        description: editingRole.description,
        role: editingRole.role,
        goal: editingRole.goal,
        backstory: editingRole.backstory,
        capabilities: editingRole.capabilities,
        icon: editingRole.icon,
        recommendedModelTier: editingRole.recommendedModelTier,
      });
    } else if (isRoleEditorVisible) {
      form.resetFields();
    }
  }, [isRoleEditorVisible, editingRole, form]);

  /* 模板选择 */
  const handleTemplateChange = useCallback((templateId: string) => {
    if (!templateId) return;
    const template = BUILTIN_ROLE_TEMPLATES.find((t) => t.id === templateId);
    if (template) {
      form.setFieldsValue({
        name: template.roleDefinition.name,
        description: template.roleDefinition.description,
        role: template.roleDefinition.role,
        goal: template.roleDefinition.goal,
        backstory: template.roleDefinition.backstory,
        capabilities: template.roleDefinition.capabilities,
        icon: template.roleDefinition.icon,
        recommendedModelTier: template.roleDefinition.recommendedModelTier,
      });
    }
  }, [form]);

  /* 表单提交 */
  const handleFinish = useCallback(async (values: {
    name: string;
    description: string;
    role: string;
    goal: string;
    backstory: string;
    capabilities: RoleCapability[];
    icon: string;
    recommendedModelTier: ModelTier;
    templateId: string;
  }) => {
    setConfirmLoading(true);
    try {
      if (isEdit && editingRoleId) {
        /* 更新角色 */
        await updateRoleFetch({ data: {
          id: editingRoleId,
          updates: {
            name: values.name,
            description: values.description,
            role: values.role,
            goal: values.goal,
            backstory: values.backstory,
            capabilities: values.capabilities,
            icon: values.icon,
            recommendedModelTier: values.recommendedModelTier,
          },
        } });
        updateRoleInList(editingRoleId, {
          name: values.name,
          description: values.description,
          role: values.role,
          goal: values.goal,
          backstory: values.backstory,
          capabilities: values.capabilities,
          icon: values.icon,
          recommendedModelTier: values.recommendedModelTier,
        });
      } else {
        /* 创建角色 */
        const params: CreateRoleParams = {
          name: values.name,
          description: values.description,
          role: values.role,
          goal: values.goal,
          backstory: values.backstory,
          capabilities: values.capabilities,
          icon: values.icon,
          templateId: values.templateId || null,
          systemPromptTemplate: null,
          inputTemplate: null,
          outputTemplate: null,
          recommendedModelTier: values.recommendedModelTier,
        };
        const result = await createRoleFetch({ data: params });
        if (result?.data?.success && result.data.data) {
          addRole(result.data.data);
        }
      }
      hideRoleEditor();
      form.resetFields();
    } finally {
      setConfirmLoading(false);
    }
  }, [isEdit, editingRoleId, createRoleFetch, updateRoleFetch, addRole, updateRoleInList, hideRoleEditor, form]);

  /* 取消 */
  const handleCancel = useCallback(() => {
    hideRoleEditor();
    form.resetFields();
  }, [hideRoleEditor, form]);

  return (
    <Modal
      open={isRoleEditorVisible}
      title={isEdit ? '编辑角色' : '创建角色'}
      onCancel={handleCancel}
      confirmLoading={confirmLoading}
      onOk={() => form.submit()}
      okText={isEdit ? '保存' : '创建'}
      cancelText="取消"
      width={600}
    >
      <Form form={form} onFinish={handleFinish} layout="vertical">
        {/* 模板选择（仅新建时显示） */}
        {!isEdit && (
          <Form.Item name="templateId" label="角色模板">
            <Select
              placeholder="选择模板快速创建..."
              options={TEMPLATE_OPTIONS}
              onChange={handleTemplateChange}
              allowClear
            />
          </Form.Item>
        )}

        {/* 角色名称 */}
        <Form.Item
          name="name"
          label="角色名称"
          rules={[
            { required: true, message: '请输入角色名称' },
            { max: 20, message: '角色名称不能超过20个字符' },
          ]}
        >
          <Input placeholder="如：架构师、开发者..." />
        </Form.Item>

        {/* 角色描述 */}
        <Form.Item name="description" label="角色描述">
          <Input.TextArea placeholder="简要描述角色职责..." rows={2} />
        </Form.Item>

        {/* Role标签（CrewAI三段式之一） */}
        <Form.Item
          name="role"
          label="Role（角色定位）"
          rules={[
            { required: true, message: '请输入角色定位' },
            { max: 500, message: '不能超过500个字符' },
          ]}
        >
          <Input.TextArea placeholder="定义角色的专业定位，如：你是一位资深的系统架构师..." rows={2} />
        </Form.Item>

        {/* Goal目标（CrewAI三段式之二） */}
        <Form.Item
          name="goal"
          label="Goal（角色目标）"
          rules={[
            { required: true, message: '请输入角色目标' },
            { max: 300, message: '不能超过300个字符' },
          ]}
        >
          <Input.TextArea placeholder="定义角色的核心目标，如：设计合理的系统架构..." rows={2} />
        </Form.Item>

        {/* Backstory背景（CrewAI三段式之三） */}
        <Form.Item
          name="backstory"
          label="Backstory（角色背景）"
          rules={[
            { required: true, message: '请输入角色背景' },
            { max: 1000, message: '不能超过1000个字符' },
          ]}
        >
          <Input.TextArea placeholder="描述角色的经验背景，如：你拥有10年以上的架构经验..." rows={3} />
        </Form.Item>

        {/* 能力标签 */}
        <Form.Item name="capabilities" label="能力标签">
          <Select
            mode="multiple"
            placeholder="选择能力标签..."
            options={CAPABILITY_OPTIONS}
          />
        </Form.Item>

        {/* 图标 */}
        <Form.Item name="icon" label="图标">
          <Input placeholder="输入emoji图标，如：🏗️" />
        </Form.Item>

        {/* 推荐模型层级 */}
        <Form.Item name="recommendedModelTier" label="推荐模型层级">
          <Select
            placeholder="选择推荐模型层级..."
            options={MODEL_TIER_OPTIONS}
            allowClear
          />
        </Form.Item>
      </Form>
    </Modal>
  );
};
