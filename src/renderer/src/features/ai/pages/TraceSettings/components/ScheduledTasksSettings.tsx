// info 定时任务设置页面
import React, { useState, useCallback, useEffect } from 'react';
import styled from 'styled-components';
import { Card, Switch, Select, Input, Button, Tag, message, Space, Empty, Spin } from 'antd';
import { PlusOutlined, DeleteOutlined, EditOutlined, PlayCircleOutlined } from '@ant-design/icons';
import { Color } from '../../../../../styles/Color';
import { FontSize } from '../../../../../styles/FontSize';
import { FontWeight } from '../../../../../styles/FontWeight';
import { Modal } from '../../../../../components/Modal';
import { useScheduledTaskList, useScheduledTaskCreate, useScheduledTaskUpdate, useScheduledTaskDelete, useScheduledTaskToggle, useScheduledTaskTrigger } from '../../../../../apis/aiRuntime/scheduledTask';
import type { ScheduledTaskConfig } from '../../../../../apis/aiRuntime/scheduledTask';

const Wrapper = styled.div`
  display: flex;
  flex-direction: column;
  gap: 16px;
  max-width: 680px;
`;

const SectionTitle = styled.h3`
  font-size: ${FontSize.Large};
  font-weight: ${FontWeight.SemiBold};
  color: ${Color.TextColor};
  margin: 0 0 4px;
`;

const SectionDesc = styled.p`
  font-size: ${FontSize.Small};
  color: ${Color.TextSecondary};
  margin: 0 0 12px;
`;

const TaskCard = styled(Card)`
  .ant-card-body {
    padding: 14px 16px;
  }
`;

const TaskHeader = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 8px;
`;

const TaskName = styled.span`
  font-size: ${FontSize.Medium};
  font-weight: ${FontWeight.SemiBold};
  color: ${Color.TextColor};
`;

const TaskMeta = styled.div`
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: ${FontSize.Small};
  color: ${Color.TextSecondary};
`;

const ActionBtn = styled(Button)`
  && {
    padding: 0 4px;
    height: auto;
    font-size: ${FontSize.Small};
  }
`;

const LoadingContainer = styled.div`
  display: flex;
  align-items: center;
  justify-content: center;
  min-height: 200px;
`;

// 表单字段
interface TaskForm {
  name: string;
  cron: string;
  prompt: string;
  agentId: string;
  channelId: string;
}

const INITIAL_FORM: TaskForm = {
  name: '',
  cron: '0 8 * * *',
  prompt: '',
  agentId: 'default',
  channelId: 'dingtalk',
};

/** 定时任务设置内容组件 */
export const ScheduledTasksSettings: React.FC = () => {
  const [{ data: listData, loading }, refetchList] = useScheduledTaskList();
  const [, createTask] = useScheduledTaskCreate();
  const [, updateTask] = useScheduledTaskUpdate();
  const [, deleteTask] = useScheduledTaskDelete();
  const [, toggleTask] = useScheduledTaskToggle();
  const [, triggerTask] = useScheduledTaskTrigger();

  const [tasks, setTasks] = useState<ScheduledTaskConfig[]>([]);
  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState<TaskForm>(INITIAL_FORM);
  const [saving, setSaving] = useState(false);

  // 从后端加载任务列表
  useEffect(() => {
    if (listData?.data) {
      setTasks(listData.data);
    }
  }, [listData]);

  const handleToggle = useCallback(async (id: string, enabled: boolean) => {
    await toggleTask({ data: { id, enabled } });
    setTasks((prev) => prev.map((t) => (t.id === id ? { ...t, enabled } : t)));
  }, [toggleTask]);

  const handleDelete = useCallback(async (id: string) => {
    await deleteTask({ data: { id } });
    setTasks((prev) => prev.filter((t) => t.id !== id));
    message.success('任务已删除');
  }, [deleteTask]);

  const handleRunNow = useCallback(async (id: string) => {
    await triggerTask({ data: { id } });
    message.success('任务已触发执行');
    refetchList();
  }, [triggerTask, refetchList]);

  const openAddModal = useCallback(() => {
    setEditingId(null);
    setForm(INITIAL_FORM);
    setModalOpen(true);
  }, []);

  const openEditModal = useCallback((task: ScheduledTaskConfig) => {
    setEditingId(task.id);
    setForm({
      name: task.name,
      cron: task.cron,
      prompt: task.prompt,
      agentId: task.agentId,
      channelId: task.channelId,
    });
    setModalOpen(true);
  }, []);

  const handleSave = useCallback(async () => {
    setSaving(true);
    try {
      if (editingId) {
        await updateTask({ data: { id: editingId, patch: form } });
        message.success('任务已更新');
      } else {
        await createTask({ data: { ...form, enabled: true } });
        message.success('任务已创建');
      }
      setModalOpen(false);
      refetchList();
    } finally {
      setSaving(false);
    }
  }, [editingId, form, updateTask, createTask, refetchList]);

  if (loading) {
    return (
      <LoadingContainer>
        <Spin tip="加载任务列表..." />
      </LoadingContainer>
    );
  }

  return (
    <Wrapper>
      <SectionTitle>定时任务</SectionTitle>
      <SectionDesc>配置定时执行的 AI 任务，如每日简报、定时汇总等</SectionDesc>

      <div style={{ display: 'flex', justifyContent: 'flex-end', marginBottom: 8 }}>
        <Button type="primary" icon={<PlusOutlined />} onClick={openAddModal}>
          新建任务
        </Button>
      </div>

      {tasks.length === 0 ? (
        <Empty description="暂无定时任务" />
      ) : (
        tasks.map((task) => (
          <TaskCard key={task.id} size="small">
            <TaskHeader>
              <Space>
                <TaskName>{task.name}</TaskName>
                <Tag color={task.enabled ? 'green' : 'default'} style={{ margin: 0, fontSize: FontSize.Small }}>
                  {task.enabled ? '已启用' : '已禁用'}
                </Tag>
              </Space>
              <Space>
                <ActionBtn type="link" icon={<PlayCircleOutlined />} onClick={() => handleRunNow(task.id)}>
                  立即执行
                </ActionBtn>
                <ActionBtn type="link" icon={<EditOutlined />} onClick={() => openEditModal(task)}>
                  编辑
                </ActionBtn>
                <ActionBtn type="link" danger icon={<DeleteOutlined />} onClick={() => handleDelete(task.id)}>
                  删除
                </ActionBtn>
                <Switch checked={task.enabled} onChange={(checked) => handleToggle(task.id, checked)} size="small" />
              </Space>
            </TaskHeader>
            <TaskMeta>
              <span>⏰ {task.cron}</span>
              <span>|</span>
              <span>上次: {task.lastRun ? new Date(task.lastRun).toLocaleString('zh-CN') : '从未执行'}</span>
              <span>|</span>
              <span>下次: {task.nextRun ? new Date(task.nextRun).toLocaleString('zh-CN') : '待计算'}</span>
            </TaskMeta>
          </TaskCard>
        ))
      )}

      <Modal
        title={editingId ? '编辑任务' : '新建任务'}
        open={modalOpen}
        onCancel={() => setModalOpen(false)}
        onOk={handleSave}
        confirmLoading={saving}
        width={520}
      >
        <Space direction="vertical" style={{ width: '100%' }}>
          <div>
            <div style={{ marginBottom: 4, fontSize: FontSize.Small, color: Color.TextColor }}>任务名称</div>
            <Input
              placeholder="输入任务名称"
              value={form.name}
              onChange={(e) => setForm((prev) => ({ ...prev, name: e.target.value }))}
            />
          </div>
          <div>
            <div style={{ marginBottom: 4, fontSize: FontSize.Small, color: Color.TextColor }}>Cron 表达式</div>
            <Input
              placeholder="如: 0 8 * * *"
              value={form.cron}
              onChange={(e) => setForm((prev) => ({ ...prev, cron: e.target.value }))}
            />
          </div>
          <div>
            <div style={{ marginBottom: 4, fontSize: FontSize.Small, color: Color.TextColor }}>Prompt</div>
            <Input.TextArea
              rows={3}
              placeholder="输入 AI 执行的提示词"
              value={form.prompt}
              onChange={(e) => setForm((prev) => ({ ...prev, prompt: e.target.value }))}
            />
          </div>
          <div>
            <div style={{ marginBottom: 4, fontSize: FontSize.Small, color: Color.TextColor }}>Agent</div>
            <Select
              style={{ width: '100%' }}
              value={form.agentId}
              onChange={(value) => setForm((prev) => ({ ...prev, agentId: value }))}
              options={[{ label: '默认 Agent', value: 'default' }]}
            />
          </div>
          <div>
            <div style={{ marginBottom: 4, fontSize: FontSize.Small, color: Color.TextColor }}>发布渠道</div>
            <Select
              style={{ width: '100%' }}
              value={form.channelId}
              onChange={(value) => setForm((prev) => ({ ...prev, channelId: value }))}
              options={[{ label: '钉钉', value: 'dingtalk' }, { label: '飞书', value: 'lark' }]}
            />
          </div>
        </Space>
      </Modal>
    </Wrapper>
  );
};