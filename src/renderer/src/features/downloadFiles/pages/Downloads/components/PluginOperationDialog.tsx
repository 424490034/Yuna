import { t } from '../../../i18n';
import React, { useCallback, useMemo } from 'react';
import { Form, Modal } from 'antd';
import styled from 'styled-components';
import { useWindowWrapperConfigContext } from '../../../../../providers/windowWrapperConfig';
import { useMessage } from '../../../../../hooks/useMessage';
import { DownloaderButton } from '../../../components/ui/Button';
import { DownloaderTheme } from '../../../styles/tokens';
import { normalizeOperationParams } from '../utils/pluginOperationParams';
import {
  buildOperationFieldRules,
  renderOperationField,
} from './pluginOperationFields';
import type { DownloadPluginOperation } from '../../../../../../../main/utils/downloadPlugins/types';
import type { DownloadTaskView } from '../types';

/** 插件操作请求 */
export interface PluginOperationRequest {
  /** 插件标识 */
  pluginId: string;
  /** 插件名称 */
  pluginName: string;
  /** 任务操作 */
  operation: DownloadPluginOperation;
  /** 目标任务 */
  task: DownloadTaskView;
}

/** 插件操作对话框属性 */
export interface PluginOperationDialogProps {
  /** 是否显示 */
  open: boolean;
  /** 操作请求 */
  request: PluginOperationRequest | null;
  /** 是否提交中 */
  submitting: boolean;
  /** 取消回调 */
  onCancel: () => void;
  /** 提交回调 */
  onSubmit: (params: Record<string, string | number | boolean>) => void;
}

/** 说明文本 */
const Description = styled.p`
  margin: 0 0 12px;
  font-size: ${DownloaderTheme.fontSize.small};
  line-height: 1.6;
  color: var(--dl-muted-foreground);
`;

/** 表单区域 */
const FormArea = styled.div`
  .ant-form-item {
    margin-bottom: 12px;
  }

  .ant-form-item-label > label {
    height: auto;
    font-size: ${DownloaderTheme.fontSize.small};
    color: var(--dl-muted-foreground);
  }
`;

/** 底部操作区 */
const Footer = styled.div`
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 8px;
`;

/**
 * 插件任务操作参数对话框
 * @param props 对话框属性
 * @returns 对话框元素
 */
export const PluginOperationDialog: React.FC<PluginOperationDialogProps> = ({
  open,
  request,
  submitting,
  onCancel,
  onSubmit,
}: PluginOperationDialogProps) => {
  const { containerId } = useWindowWrapperConfigContext();
  const message = useMessage();
  const [form] = Form.useForm<Record<string, unknown>>();
  const schema = request?.operation.params;
  const fields = useMemo(
    () => (schema ? Object.entries(schema.properties) : []),
    [schema],
  );
  const requiredFields = useMemo(
    () => new Set(schema?.required ?? []),
    [schema],
  );
  const initialValues = useMemo(() => {
    const values: Record<string, unknown> = {};
    fields.forEach(([key, field]) => {
      if (field.default !== undefined) {
        values[key] =
          field.enum && field.enum.length > 0
            ? JSON.stringify(field.default)
            : field.default;
      } else if (field.type === 'boolean') {
        values[key] = false;
      } else {
        values[key] = '';
      }
    });
    return values;
  }, [fields]);

  // 表单提交
  const handleFinish = useCallback(
    (raw: Record<string, unknown>) => {
      const result = normalizeOperationParams(schema, raw);
      if (result.errors.length > 0) {
        message.error(result.errors[0]);
        return;
      }
      onSubmit(result.values);
    },
    [message, onSubmit, schema],
  );

  // 触发校验与提交
  const handleSubmit = useCallback(() => {
    void form.submit();
  }, [form]);

  // 关闭对话框
  const handleCancel = useCallback(() => {
    if (!submitting) {
      onCancel();
    }
  }, [onCancel, submitting]);

  return (
    <Modal
      open={open}
      title={request?.operation.title ?? t("Plugin operation")}
      width="min(520px, calc(100% - 32px))"
      centered
      destroyOnHidden
      mask={{ closable: !submitting }}
      closable={!submitting}
      className="dl-plugin-operation-modal"
      getContainer={() =>
        containerId
          ? ((document.getElementById(containerId) as HTMLElement) ??
            document.body)
          : document.body
      }
      onCancel={handleCancel}
      footer={
        <Footer>
          <DownloaderButton
            size="sm"
            variant="outline"
            disabled={submitting}
            onClick={handleCancel}
          >
            {t("Cancel")}
          </DownloaderButton>
          <DownloaderButton
            size="sm"
            variant="primary"
            loading={submitting}
            disabled={submitting}
            onClick={handleSubmit}
          >
            {t("Run")}
          </DownloaderButton>
        </Footer>
      }
    >
      <FormArea>
        <Description>
          {request
            ? `${request.pluginName} · ${request.task.name}`
            : ''}
          {request?.operation.description
            ? ` ${request.operation.description}`
            : ''}
        </Description>
        <Form
          form={form}
          layout="vertical"
          initialValues={initialValues}
          onFinish={handleFinish}
        >
          {fields.map(([key, field]) => (
            <Form.Item
              key={key}
              name={key}
              label={field.title ?? key}
              rules={buildOperationFieldRules(
                field,
                requiredFields.has(key),
              )}
              valuePropName={field.type === 'boolean' ? 'checked' : 'value'}
              extra={field.description}
            >
              {renderOperationField(field)}
            </Form.Item>
          ))}
        </Form>
      </FormArea>
    </Modal>
  );
};
