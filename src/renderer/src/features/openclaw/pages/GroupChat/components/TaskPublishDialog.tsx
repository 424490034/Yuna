/**
 * 任务发布弹窗组件
 * 支持输入任务描述、选择优先级、附加上下文
 * 参照ChatDev的chat_chain.py设计
 */
import React, { useCallback } from 'react';
import { Modal, Form, Input, Select } from 'antd';
import { useTaskStore } from '../stores/taskStore';
import { useRoomStore } from '../stores/roomStore';
import { useTaskPublish } from '../../../apis';
import { TaskPriority } from '../types/task';

/* 优先级选项 */
const PRIORITY_OPTIONS = [
  { value: TaskPriority.Low, label: '⬇️ 低' },
  { value: TaskPriority.Medium, label: '➡️ 中' },
  { value: TaskPriority.High, label: '⬆️ 高' },
  { value: TaskPriority.Urgent, label: '🔥 紧急' },
];

/* 任务发布弹窗组件 */
export const TaskPublishDialog: React.FC = () => {
  /* Store */
  const isTaskPublishVisible = useTaskStore((s) => s.isTaskPublishVisible);
  const hideTaskPublish = useTaskStore((s) => s.hideTaskPublish);
  const addTask = useTaskStore((s) => s.addTask);
  const activeRoomId = useRoomStore((s) => s.activeRoomId);

  /* API */
  const [, publishTaskFetch] = useTaskPublish();

  /* 表单 */
  const [form] = Form.useForm();

  /* 表单提交 */
  const handleFinish = useCallback(
    async (values: {
      description: string;
      priority: TaskPriority;
      context: string;
    }) => {
      const result = await publishTaskFetch({
        data: {
          roomId: activeRoomId ?? '',
          description: values.description,
          priority: values.priority,
          context: values.context || null,
        },
      });
      if (result?.data?.success && result.data.data) {
        addTask(result.data.data);
      }
      hideTaskPublish();
      form.resetFields();
    },
    [publishTaskFetch, addTask, hideTaskPublish, form, activeRoomId],
  );

  /* 取消 */
  const handleCancel = useCallback(() => {
    hideTaskPublish();
    form.resetFields();
  }, [hideTaskPublish, form]);

  return (
    <Modal
      open={isTaskPublishVisible}
      title="发布任务"
      onCancel={handleCancel}
      onOk={() => form.submit()}
      okText="发布"
      cancelText="取消"
      width={560}
    >
      <Form form={form} onFinish={handleFinish} layout="vertical">
        {/* 任务描述 */}
        <Form.Item
          name="description"
          label="任务描述"
          rules={[
            { required: true, message: '请输入任务描述' },
            { max: 2000, message: '任务描述不能超过2000个字符' },
          ]}
        >
          <Input.TextArea
            placeholder="描述你需要完成的任务，协调者Agent将自动拆解为子任务..."
            rows={4}
          />
        </Form.Item>

        {/* 优先级 */}
        <Form.Item
          name="priority"
          label="优先级"
          initialValue={TaskPriority.Medium}
        >
          <Select options={PRIORITY_OPTIONS} />
        </Form.Item>

        {/* 附加上下文 */}
        <Form.Item name="context" label="附加上下文">
          <Input.TextArea
            placeholder="提供额外的背景信息或约束条件（可选）"
            rows={2}
          />
        </Form.Item>
      </Form>
    </Modal>
  );
};
