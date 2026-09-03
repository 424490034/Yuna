﻿// info 项目集编辑面板（右侧面板编辑态：新建/编辑复用，基本信息表单 + 成员编辑器，成员卡片默认折叠）
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Button, Input, Select, Spin } from 'antd';
import { DeleteOutlined, DownOutlined, RightOutlined } from '@ant-design/icons';
import { Form as SmartForm } from '../../../../../../../../../components/Form';
import { useMessage } from '../../../../../../../../../hooks/useMessage';
import {
  useProjectList,
  useProjectGroupDetail,
} from '../../../../../../../apis/project';
import {
  PROJECT_GROUP_ROLE_CUSTOM,
  ProjectGroupRoleOptions,
  projectGroupRoleLabel,
} from '../../../../../../../consts/projectGroupRole';
import type {
  EditProjectGroupRequest,
  GroupMemberInput,
} from '../../../../../../../../../../../main/utils/nodeServer/types/project/groupTypes';
import {
  AddMemberRow,
  CardActionRow,
  CollapsedActions,
  CollapsedLeft,
  CollapsedMemberRow,
  ExpandedMemberCard,
  FooterRow,
  MemberFormItem,
  PanelTitle,
  SectionTitle,
  TypeBadge,
  WarnBadge,
} from '../styles';

// info 编辑器内成员状态（projectId 待选时为 0）
type EditorMember = GroupMemberInput & {
  // info 展开态标记（默认折叠）
  expanded: boolean;
  // info 是否自定义角色输入
  customRole: boolean;
};

// info 编辑面板入参
interface GroupEditPanelProps {
  // info 编辑目标（null = 新建；id 为 0 表示新建）
  editing: {
    id: number;
    name: string;
    description?: string;
  } | null;
  // info 提交回调（组装 create/edit 请求）
  onSubmit: (req: EditProjectGroupRequest) => Promise<void>;
  // info 取消回调（面板收起）
  onCancel: () => void;
  // info 面板打开信号（变化时重置表单）
  openSignal: number;
}

// info 空白成员模板（默认展开，供即时填写）
const EMPTY_MEMBER: EditorMember = {
  projectId: 0,
  remark: '',
  role: '',
  expanded: true,
  customRole: false,
};

/** 项目集编辑面板 */
export const GroupEditPanel = ({
  editing,
  onSubmit,
  onCancel,
  openSignal,
}: GroupEditPanelProps) => {
  // info 表单实例
  const [form] = SmartForm.useForm<{
    name: string;
    description?: string;
  }>();

  // info 全局消息
  const { warning } = useMessage();

  // info 成员编辑器状态（受控数组）
  const [members, setMembers] = useState<EditorMember[]>([]);

  // info 提交 loading
  const [submitting, setSubmitting] = useState(false);

  // info 编辑态拉取已有成员（详情接口，成员含项目摘要）
  const [{ data: detailData, loading: detailLoading }, fetchDetail] =
    useProjectGroupDetail(editing?.id ?? 0);

  // info 成员录入转编辑器状态（折叠态 + 自定义角色判定）
  const toEditorMembers = useCallback(
    (list: GroupMemberInput[]): EditorMember[] =>
      list.map((member) => ({
        ...member,
        expanded: false,
        customRole: !ProjectGroupRoleOptions.some(
          (option) => option.value === member.role,
        ),
      })),
    [],
  );

  // info 面板挂载/打开信号变化时重置表单；编辑态异步用详情接口数据回填成员
  useEffect(() => {
    form.setFieldsValue({
      name: editing?.name ?? '',
      description: editing?.description ?? '',
    });
    setMembers([]);
    setSubmitting(false);
    // info 编辑态拉取详情回填已有成员
    if (editing?.id) {
      fetchDetail();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openSignal]);

  // info 详情返回后用已有成员覆盖编辑器状态（仅编辑态）
  useEffect(() => {
    if (editing?.id && detailData?.members) {
      setMembers(
        toEditorMembers(
          detailData.members.map(({ projectId, remark, role, sort }) => ({
            projectId,
            remark,
            role,
            sort,
          })),
        ),
      );
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [detailData]);

  // info 可选项目列表（复用项目列表接口，一次拉 200 条足够绑定选择）
  const [{ data: projectData }] = useProjectList(200);

  // info 项目下拉 options（label = 项目名，value = id）
  const projectOptions = useMemo(() => {
    return (projectData?.list ?? []).map((project) => ({
      label: project.projectName,
      value: project.id,
    }));
  }, [projectData?.list]);

  // info 已选项目 id 集合（下拉过滤已选，保证组内去重）
  const selectedIds = useMemo(
    () => new Set(members.map((member) => member.projectId)),
    [members],
  );

  // info 项目下拉 options（已选项目置灰禁用保证组内去重，保留在列表中以确保选中项 label 回显）
  const availableProjectOptions = useMemo(
    () =>
      projectOptions.map((option) => ({
        ...option,
        disabled: selectedIds.has(option.value as number),
      })),
    [projectOptions, selectedIds],
  );

  // info 角色下拉 options（预置 + 自定义哨兵）
  const roleOptions = useMemo(
    () => [
      ...ProjectGroupRoleOptions.map((option) => ({ ...option })),
      { label: '自定义...', value: PROJECT_GROUP_ROLE_CUSTOM },
    ],
    [],
  );

  // info 更新指定下标成员字段
  const patchMember = useCallback(
    (index: number, patch: Partial<EditorMember>) => {
      setMembers((prev) =>
        prev.map((member, i) =>
          i === index ? { ...member, ...patch } : member,
        ),
      );
    },
    [],
  );

  // info 追加空白成员（自动展开）
  const handleAddMember = useCallback(() => {
    setMembers((prev) => [...prev, { ...EMPTY_MEMBER }]);
  }, []);

  // info 删除指定下标成员
  const handleRemoveMember = useCallback((index: number) => {
    setMembers((prev) => prev.filter((_, i) => i !== index));
  }, []);

  // info 提交（表单校验通过后触发 + 成员完整性校验 + 组装请求）
  const handleSubmit = useCallback(
    async (values: { name: string; description?: string }) => {
      // info 成员完整性校验（projectId/remark/role 齐全）
      for (let index = 0; index < members.length; index++) {
        const member = members[index];
        if (!member.projectId) {
          warning(`第 ${index + 1} 个成员还未选择项目`);
          return;
        }
        if (!member.remark.trim()) {
          warning(`第 ${index + 1} 个成员还未填写绑定说明`);
          return;
        }
        if (!member.role.trim()) {
          warning(`第 ${index + 1} 个成员还未选择角色`);
          return;
        }
      }
      // info 提交期间锁定按钮
      setSubmitting(true);
      try {
        await onSubmit({
          id: editing?.id ?? 0,
          name: values.name,
          description: values.description,
          members: members.map(
            ({ projectId, remark, role, sort }, index) => ({
              projectId,
              remark,
              role,
              sort: sort ?? index,
            }),
          ),
        });
      } finally {
        setSubmitting(false);
      }
    },
    [members, editing, onSubmit, warning],
  );

  return (
    <Spin spinning={submitting || detailLoading}>
      {/* 面板标题 */}
      <PanelTitle>{editing ? '编辑项目集' : '新建项目集'}</PanelTitle>
      <SmartForm form={form} onFinish={handleSubmit} shouldShowFooter={false}>
        {/* 名称 */}
        <SmartForm.Item
          label="项目集名称"
          name="name"
          rules={[
            { required: true, message: '请输入项目集名称' },
            { max: 50, message: '名称不能超过 50 字' },
          ]}
        >
          <Input placeholder="请输入项目集名称" />
        </SmartForm.Item>
        {/* 描述 */}
        <SmartForm.Item
          label="描述"
          name="description"
          rules={[{ max: 200, message: '描述不能超过 200 字' }]}
        >
          <Input.TextArea
            placeholder="请输入项目集描述（选填）"
            autoSize={{ minRows: 2, maxRows: 4 }}
          />
        </SmartForm.Item>
      </SmartForm>

      {/* 成员编辑器 */}
      <SectionTitle>绑定项目（{members.length}）</SectionTitle>
      {members.map((member, index) =>
        // info 展开态渲染编辑表单，折叠态渲染单行卡片
        member.expanded ? (
          <ExpandedMemberCard key={`${index}-${member.projectId}`}>
            {/* 项目选择 */}
            <MemberFormItem label="项目" required>
              <Select
                value={member.projectId || undefined}
                placeholder="请选择项目"
                options={availableProjectOptions}
                onChange={(value: number) =>
                  patchMember(index, { projectId: value })
                }
              />
            </MemberFormItem>
            {/* 绑定说明（必填） */}
            <MemberFormItem label="绑定说明" required>
              <Input.TextArea
                value={member.remark}
                placeholder="请填写该项目的职责说明（提供给模型理解，≤200 字）"
                maxLength={200}
                showCount
                autoSize={{ minRows: 2, maxRows: 4 }}
                onChange={(e) =>
                  patchMember(index, { remark: e.target.value })
                }
              />
            </MemberFormItem>
            {/* 角色 */}
            <MemberFormItem label="角色" required>
              {member.customRole ? (
                /* info 自定义角色输入 */
                <Input
                  value={member.role}
                  placeholder="请输入自定义角色"
                  maxLength={50}
                  onChange={(e) =>
                    patchMember(index, { role: e.target.value })
                  }
                />
              ) : (
                /* info 预置角色下拉 */
                <Select
                  value={member.role || undefined}
                  placeholder="请选择角色"
                  options={roleOptions}
                  onChange={(value: string) => {
                    // info 自定义哨兵不落库，切换为自由输入；预置角色直接赋值
                    const isCustom = value === PROJECT_GROUP_ROLE_CUSTOM;
                    patchMember(index, {
                      role: isCustom ? '' : value,
                      customRole: isCustom,
                    });
                  }}
                />
              )}
            </MemberFormItem>
            {/* 操作行：收起 / 移除 */}
            <CardActionRow>
              <Button
                size="small"
                type="text"
                icon={<DownOutlined />}
                onClick={() => patchMember(index, { expanded: false })}
              >
                收起
              </Button>
              <Button
                size="small"
                type="text"
                danger
                icon={<DeleteOutlined />}
                onClick={() => handleRemoveMember(index)}
              >
                移除
              </Button>
            </CardActionRow>
          </ExpandedMemberCard>
        ) : (
          /* info 折叠态：项目名 + 角色 + 展开/删除 */
          <CollapsedMemberRow key={`${index}-${member.projectId}`}>
            <CollapsedLeft>
              {/* 项目名（已选）或占位 */}
              <span>
                {member.projectId
                  ? (projectOptions.find(
                      (option) => option.value === member.projectId,
                    )?.label ?? `项目 ${member.projectId}`)
                  : '未选择项目'}
              </span>
              {/* 角色徽标（已选） */}
              {member.role && (
                <TypeBadge>{projectGroupRoleLabel(member.role)}</TypeBadge>
              )}
              {/* 说明未填提示 */}
              {!member.remark.trim() && <WarnBadge>待补说明</WarnBadge>}
            </CollapsedLeft>
            <CollapsedActions>
              {/* 展开 */}
              <span
                className="action-item"
                onClick={() => patchMember(index, { expanded: true })}
              >
                <RightOutlined />
              </span>
              {/* 删除 */}
              <span
                className="action-item"
                onClick={() => handleRemoveMember(index)}
              >
                <DeleteOutlined />
              </span>
            </CollapsedActions>
          </CollapsedMemberRow>
        ),
      )}
      {/* 添加成员入口 */}
      <AddMemberRow onClick={handleAddMember}>+ 添加成员</AddMemberRow>

      {/* 底部操作行：保存 / 取消 */}
      <FooterRow>
        <Button onClick={onCancel} disabled={submitting}>
          取消
        </Button>
        <Button
          type="primary"
          loading={submitting}
          onClick={() => form.submit()}
        >
          {editing ? '保存' : '创建'}
        </Button>
      </FooterRow>
    </Spin>
  );
};
