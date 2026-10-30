/**
 * 渠道编辑弹窗
 * 用于创建和编辑渠道配置
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Form, message } from 'antd';
import { Modal } from '../../../../../components/Modal';
import { getAiWindowContainer } from '../../../../../utils/windowContainer';
import { ChannelFormFields, transformFormToParams, transformFormFromApi } from '../ChannelForms';
import type { ChannelFormValues } from '../ChannelForms';
import { getChannelMeta } from '../channelTypes';
import type { UseChannelsReturn } from '../hooks/useChannels';

/* 编辑弹窗属性 */
interface ChannelEditModalProps {
  /* 是否显示 */
  open: boolean;
  /* 渠道类型 */
  channelType: string;
  /* 账号 ID（编辑模式） */
  accountId?: string;
  /* 是否编辑模式 */
  isEdit: boolean;
  /* 渠道 Hook */
  channelsApi: UseChannelsReturn;
  /* 关闭回调 */
  onClose: () => void;
  /* 保存成功回调 */
  onSaved: () => void;
}

/**
 * 渠道编辑弹窗
 * 支持新增和编辑两种模式
 */
export function ChannelEditModal({
  open,
  channelType,
  accountId,
  isEdit,
  channelsApi,
  onClose,
  onSaved,
}: ChannelEditModalProps) {
  const [form] = Form.useForm<ChannelFormValues>();
  const [saving, setSaving] = useState(false);
  const meta = getChannelMeta(channelType);
  const { getForm, saveConfig } = channelsApi;

  /* 标题 */
  const title = useMemo(
    () => (isEdit ? `编辑 ${meta?.name || channelType} 配置` : `添加 ${meta?.name || channelType} 账号`),
    [channelType, isEdit, meta],
  );

  /* 打开时加载表单数据 */
  useEffect(() => {
    if (open && isEdit && accountId) {
      getForm({ channelType, accountId }).then((res: { success: boolean; values?: Record<string, string>; error?: string }) => {
        if (res.success && res.values) {
          form.setFieldsValue(transformFormFromApi(res.values) as unknown as ChannelFormValues);
        }
      }).catch(() => {
        form.setFieldsValue({ enabled: true });
      });
    } else if (open) {
      form.resetFields();
      form.setFieldsValue({ enabled: true });
    }
  }, [open, channelType, accountId, isEdit, getForm, form]);

  /* 保存 */
  const handleSave = useCallback(async () => {
    setSaving(true);
    try {
      const values = await form.validateFields();
      const params = {
        channelType,
        accountId: accountId || `bot-${channelType}-${Date.now()}`,
        ...transformFormToParams(channelType, values),
      };

      const res = await saveConfig(params as Parameters<typeof saveConfig>[0]);
      if (res.success) {
        message.success(isEdit ? '配置已更新' : '渠道已添加');
        onSaved();
        onClose();
      } else {
        message.error(res.error || '保存失败');
      }
    } catch {
      // 表单验证失败
    } finally {
      setSaving(false);
    }
  }, [channelType, accountId, isEdit, form, saveConfig, onSaved, onClose]);

  return (
    <Modal
      title={title}
      open={open}
      onOk={handleSave}
      onCancel={onClose}
      okText="保存"
      cancelText="取消"
      confirmLoading={saving}
      destroyOnHidden
      getContainer={() => getAiWindowContainer()}
    >
      <div style={{ width: '100%' }}>
        <Form
          form={form}
          layout="vertical"
          style={{ marginTop: 16 }}
        >
          <ChannelFormFields channelType={channelType} />
        </Form>
      </div>
    </Modal>
  );
}