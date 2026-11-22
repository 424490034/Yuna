import { t } from '../../../i18n';
import React from 'react';
import { Form } from 'antd';
import {
  DownloaderInput,
  DownloaderTextarea,
} from '../../../components/ui/Form';
import { RETRY_FIELDS } from '../utils/retryParams';
import { FieldGrid, FieldItem, FormArea } from './RetryWithParamsDialog.styles';

/** 重试参数字段属性 */
interface RetryParamsFormProps {
  /** 是否禁用输入 */
  busy: boolean;
}

/**
 * 渲染重试参数表单字段
 * @param props 表单属性
 * @returns 表单字段
 */
export const RetryParamsForm: React.FC<RetryParamsFormProps> = ({
  busy,
}: RetryParamsFormProps) => (
  <FormArea>
    <FieldGrid>
      {RETRY_FIELDS.map((field) => (
        <FieldItem key={field.name} $full={field.full}>
          <Form.Item name={field.name} label={t(field.label)}>
            {field.kind === 'number' ? (
              <DownloaderInput
                type="number"
                min={1}
                max={128}
                disabled={busy}
              />
            ) : field.kind === 'textarea' ? (
              <DownloaderTextarea rows={3} disabled={busy} />
            ) : (
              <DownloaderInput disabled={busy} placeholder={field.placeholder} />
            )}
          </Form.Item>
        </FieldItem>
      ))}
    </FieldGrid>
  </FormArea>
);
