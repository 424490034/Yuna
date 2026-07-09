/**
 * 公司编辑弹窗组件
 * 支持创建和编辑公司，含模板选择、策略配置、仓库导入角色
 * 参照CrewAI的Crew配置设计
 */
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Form, Input, Select, InputNumber, Switch, Radio } from 'antd';
import { useCompanyStore } from '../stores/companyStore';
import { useRoomStore } from '../stores/roomStore';
import { useCompanyCreate, useCompanyUpdate } from '../../../apis';
import { useMessage } from '../../../../../hooks/useMessage';
import {
  CollaborationMode,
  BUILTIN_COMPANY_TEMPLATES,
  DEFAULT_COMPANY_POLICY,
} from '../types/company';
import type { CompanyPolicy, Company } from '../types/company';
import { RepoImportPanel } from './RepoImportPanel';
import { useRepoImportStore } from '../stores/repoImportStore';
import { Modal } from '../../../../../components/Modal';

/* 角色来源选项 */
const ROLE_SOURCE_OPTIONS = [
  { value: 'empty', label: '空白公司' },
  { value: 'template', label: '内置模板' },
  { value: 'repo', label: '从仓库导入' },
];

/* 模板选项 */
const TEMPLATE_OPTIONS = [
  { value: '', label: '空白公司' },
  ...BUILTIN_COMPANY_TEMPLATES.map((t) => ({
    value: t.id,
    label: `${t.icon} ${t.name}`,
  })),
];

/* 协作模式选项 */
const COLLABORATION_OPTIONS = [
  { value: CollaborationMode.Sprint, label: '🏃 冲刺模式（顺序执行）' },
  { value: CollaborationMode.Waterfall, label: '🏗️ 瀑布模式（层级执行）' },
  { value: CollaborationMode.Hybrid, label: '🔄 混合模式' },
];

/* 消息审核策略选项 */
const REVIEW_POLICY_OPTIONS = [
  { value: 'none', label: '无审核' },
  { value: 'pre_review', label: '发送前审核' },
  { value: 'post_review', label: '发送后审核' },
];

/* 知识范围选项 */
const KNOWLEDGE_SCOPE_OPTIONS = [
  { value: 'global', label: '全局' },
  { value: 'company', label: '仅公司内' },
];

/* 公司编辑弹窗组件 */
export const CompanyEditorDialog: React.FC = () => {
  /* Store */
  const isCompanyEditorVisible = useCompanyStore(
    (s) => s.isCompanyEditorVisible,
  );
  const editingCompanyId = useCompanyStore((s) => s.editingCompanyId);
  const companies = useCompanyStore((s) => s.companies);
  const hideCompanyEditor = useCompanyStore((s) => s.hideCompanyEditor);
  const addCompany = useCompanyStore((s) => s.addCompany);
  const updateCompanyInList = useCompanyStore((s) => s.updateCompanyInList);
  const setActiveRoomId = useRoomStore((s) => s.setActiveRoomId);
  const addRoom = useRoomStore((s) => s.addRoom);

  /* API */
  const [, createCompanyFetch] = useCompanyCreate();
  const [, updateCompanyFetch] = useCompanyUpdate();

  /* 消息提示 */
  const { error: showError } = useMessage();

  /* 角色来源选择 */
  const [roleSource, setRoleSource] = useState<string>('empty');

  /* 仓库导入Store */
  const importing = useRepoImportStore((s) => s.importing);

  /* 表单 */
  const [form] = Form.useForm();

  /* 当前编辑的公司 */
  const editingCompany = useMemo(
    () => companies.find((c) => c.id === editingCompanyId),
    [companies, editingCompanyId],
  );

  /* 是否为编辑模式 */
  const isEdit = useMemo(() => !!editingCompanyId, [editingCompanyId]);

  /* 初始化表单值 */
  useEffect(() => {
    if (isCompanyEditorVisible && editingCompany) {
      form.setFieldsValue({
        name: editingCompany.name,
        description: editingCompany.description,
        icon: editingCompany.icon,
        templateId: editingCompany.templateId ?? '',
        maxConcurrentAgents: editingCompany.policy.maxConcurrentAgents,
        taskTimeoutMs: editingCompany.policy.taskTimeoutMs,
        allowAutonomousDecision: editingCompany.policy.allowAutonomousDecision,
        messageReviewPolicy: editingCompany.policy.messageReviewPolicy,
        knowledgeScope: editingCompany.policy.knowledgeScope,
        collaborationMode: editingCompany.policy.collaborationMode,
        maxTaskDecompositionDepth:
          editingCompany.policy.maxTaskDecompositionDepth,
        systemPrompt: editingCompany.policy.systemPrompt,
      });
    } else if (isCompanyEditorVisible) {
      form.resetFields();
    }
  }, [isCompanyEditorVisible, editingCompany, form]);

  /* 模板选择 */
  const handleTemplateChange = useCallback(
    (templateId: string) => {
      if (!templateId) return;
      const template = BUILTIN_COMPANY_TEMPLATES.find(
        (t) => t.id === templateId,
      );
      if (template) {
        form.setFieldsValue({
          name: template.name,
          description: template.description,
          icon: template.icon,
          maxConcurrentAgents: template.defaultPolicy.maxConcurrentAgents,
          taskTimeoutMs: template.defaultPolicy.taskTimeoutMs,
          allowAutonomousDecision:
            template.defaultPolicy.allowAutonomousDecision,
          messageReviewPolicy: template.defaultPolicy.messageReviewPolicy,
          knowledgeScope: template.defaultPolicy.knowledgeScope,
          collaborationMode: template.defaultPolicy.collaborationMode,
          maxTaskDecompositionDepth:
            template.defaultPolicy.maxTaskDecompositionDepth,
          systemPrompt: template.defaultPolicy.systemPrompt,
        });
      }
    },
    [form],
  );

  /* 表单提交 */
  const handleFinish = useCallback(
    async (values: {
      name: string;
      description: string;
      icon: string;
      templateId: string;
      maxConcurrentAgents: number;
      taskTimeoutMs: number;
      allowAutonomousDecision: boolean;
      messageReviewPolicy: string;
      knowledgeScope: string;
      collaborationMode: CollaborationMode;
      maxTaskDecompositionDepth: number;
      systemPrompt: string;
    }) => {
      /* 构建策略对象 */
      const policy: CompanyPolicy = {
        ...DEFAULT_COMPANY_POLICY,
        maxConcurrentAgents: values.maxConcurrentAgents,
        taskTimeoutMs: values.taskTimeoutMs,
        allowAutonomousDecision: values.allowAutonomousDecision,
        messageReviewPolicy:
          values.messageReviewPolicy as CompanyPolicy['messageReviewPolicy'],
        knowledgeScope:
          values.knowledgeScope as CompanyPolicy['knowledgeScope'],
        collaborationMode: values.collaborationMode,
        maxTaskDecompositionDepth: values.maxTaskDecompositionDepth,
        systemPrompt: values.systemPrompt,
      };

      if (isEdit && editingCompanyId) {
        /* 更新公司 */
        const result = await updateCompanyFetch({
          data: {
            companyId: editingCompanyId,
            updates: {
              name: values.name,
              description: values.description,
              icon: values.icon || null,
              policy,
            },
          },
        });
        if (result?.data?.success) {
          updateCompanyInList(editingCompanyId, {
            name: values.name,
            description: values.description,
            icon: values.icon || null,
            policy: { ...DEFAULT_COMPANY_POLICY, ...policy },
          });
        } else {
          showError(result?.data?.error?.message ?? '更新公司失败');
        }
      } else {
        /* 创建公司 */
        const result = await createCompanyFetch({
          data: {
            name: values.name,
            description: values.description,
            templateId: values.templateId || null,
            policy,
            icon: values.icon || null,
          },
        });
        if (result?.data?.success && result.data.data) {
          const companyData = result.data.data as Company & {
            _autoCreatedRoomId?: string;
          };
          addCompany(companyData);
          /* 自动跳转到关联房间 */
          const autoRoomId = companyData._autoCreatedRoomId;
          if (autoRoomId) {
            addRoom({
              id: autoRoomId,
              name: values.name,
              description: values.description ?? '',
              status: 'active',
              companyId: companyData.id,
              members: [],
              config: {
                maxMembers: 10,
                autoInviteAgent: true,
                messageRetentionDays: 30,
                systemPrompt: null,
              },
              createdAt: Date.now(),
              updatedAt: Date.now(),
              createdBy: 'user',
              lastActiveAt: Date.now(),
              unreadCount: 0,
            });
            setActiveRoomId(autoRoomId);
          }
        }
      }
      hideCompanyEditor();
      form.resetFields();
    },
    [
      isEdit,
      editingCompanyId,
      createCompanyFetch,
      updateCompanyFetch,
      addCompany,
      updateCompanyInList,
      hideCompanyEditor,
      form,
      setActiveRoomId,
      addRoom,
      showError,
    ],
  );

  /* 取消 */
  const handleCancel = useCallback(() => {
    hideCompanyEditor();
    form.resetFields();
  }, [hideCompanyEditor, form]);

  return (
    <Modal
      open={isCompanyEditorVisible}
      title={isEdit ? '编辑公司' : '创建公司'}
      onCancel={handleCancel}
      onOk={() => form.submit()}
      okText={isEdit ? '保存' : roleSource === 'repo' ? '导入并创建' : '创建'}
      okButtonProps={{ loading: importing }}
      cancelText="取消"
      width={720}
    >
      <div
        style={{
          maxHeight: 500,
          overflowY: 'auto',
        }}
      >
        <Form form={form} onFinish={handleFinish} layout="vertical">
          {/* 模板选择（仅新建时显示） */}
          {!isEdit && (
            <Form.Item name="templateId" label="公司模板">
              <Select
                placeholder="选择模板快速创建..."
                options={TEMPLATE_OPTIONS}
                onChange={handleTemplateChange}
                allowClear
              />
            </Form.Item>
          )}

          {/* 公司名称 */}
          <Form.Item
            name="name"
            label="公司名称"
            rules={[
              { required: true, message: '请输入公司名称' },
              { max: 50, message: '公司名称不能超过50个字符' },
            ]}
          >
            <Input placeholder="如：智创科技..." />
          </Form.Item>

          {/* 公司描述 */}
          <Form.Item name="description" label="公司描述">
            <Input.TextArea placeholder="简要描述公司定位和目标..." rows={2} />
          </Form.Item>

          {/* 公司图标 */}
          <Form.Item name="icon" label="公司图标">
            <Input placeholder="输入emoji图标，如 🏢" />
          </Form.Item>

          {/* 协作模式 */}
          <Form.Item
            name="collaborationMode"
            label="协作模式"
            initialValue={CollaborationMode.Sprint}
          >
            <Select options={COLLABORATION_OPTIONS} />
          </Form.Item>

          {/* 最大并发Agent数 */}
          <Form.Item
            name="maxConcurrentAgents"
            label="最大并发Agent数"
            initialValue={5}
          >
            <InputNumber min={1} max={20} style={{ width: '100%' }} />
          </Form.Item>

          {/* 任务超时时间 */}
          <Form.Item
            name="taskTimeoutMs"
            label="任务超时时间(ms)"
            initialValue={300000}
          >
            <InputNumber
              min={30000}
              max={3600000}
              step={30000}
              style={{ width: '100%' }}
            />
          </Form.Item>

          {/* 是否允许自主决策 */}
          <Form.Item
            name="allowAutonomousDecision"
            label="允许自主决策"
            valuePropName="checked"
            initialValue={false}
          >
            <Switch />
          </Form.Item>

          {/* 消息审核策略 */}
          <Form.Item
            name="messageReviewPolicy"
            label="消息审核策略"
            initialValue="none"
          >
            <Select options={REVIEW_POLICY_OPTIONS} />
          </Form.Item>

          {/* 知识范围 */}
          <Form.Item
            name="knowledgeScope"
            label="知识范围"
            initialValue="global"
          >
            <Select options={KNOWLEDGE_SCOPE_OPTIONS} />
          </Form.Item>

          {/* 最大任务分解深度 */}
          <Form.Item
            name="maxTaskDecompositionDepth"
            label="最大任务分解深度"
            initialValue={3}
          >
            <InputNumber min={1} max={10} style={{ width: '100%' }} />
          </Form.Item>

          {/* 系统提示词 */}
          <Form.Item name="systemPrompt" label="系统提示词">
            <Input.TextArea
              placeholder="自定义公司级系统提示词（可选）"
              rows={3}
            />
          </Form.Item>

          {/* 角色来源（仅新建时显示） */}
          {!isEdit && (
            <Form.Item label="角色来源">
              <Radio.Group
                options={ROLE_SOURCE_OPTIONS}
                value={roleSource}
                onChange={(e) => setRoleSource(e.target.value)}
                optionType="button"
                buttonStyle="solid"
              />
            </Form.Item>
          )}

          {/* 仓库导入面板（选择"从仓库导入"时展示） */}
          {!isEdit && roleSource === 'repo' && <RepoImportPanel />}
        </Form>
      </div>
    </Modal>
  );
};
