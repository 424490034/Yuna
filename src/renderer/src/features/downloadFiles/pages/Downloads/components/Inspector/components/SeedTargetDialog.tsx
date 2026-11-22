import { t } from '../../../../../i18n';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Form, InputNumber, Modal } from 'antd';
import styled from 'styled-components';
import { useWindowWrapperConfigContext } from '../../../../../../../providers/windowWrapperConfig';
import { useChangeTaskOptions } from '../../../../../../../apis/aria2/query';
import { useMessage } from '../../../../../../../hooks/useMessage';
import { DownloaderTheme } from '../../../../../styles/tokens';
import {
  parseSeedTargetOptions,
  SEED_TARGET_LIMITS,
} from '../../../../../../../../../main/utils/aria2/seedTarget';
import type {
  TaskOptions,
} from '../../../../../../../apis/aria2/query';
import type { DownloadTaskView } from '../../../types';

/** 对话框内容 */
const Body = styled.div`
  display: flex;
  flex-direction: column;
  gap: 8px;

  .ant-form-item {
    margin-bottom: 12px;
  }

  .ant-form-item-label > label {
    height: auto;
    font-size: ${DownloaderTheme.fontSize.small};
    color: var(--dl-muted-foreground);
  }
`;

/** 说明文字 */
const Hint = styled.p`
  margin: 0 0 8px;
  font-size: ${DownloaderTheme.fontSize.small};
  line-height: 1.6;
  color: var(--dl-muted-foreground);
`;

/** 表单值 */
interface SeedTargetFormValues {
  /** 分享率目标 */
  seedRatio?: number;
  /** 做种时长目标（分钟） */
  seedTime?: number;
}

/** 做种目标对话框入参 */
export interface SeedTargetDialogProps {
  /** 是否打开 */
  open: boolean;
  /** 目标任务 */
  task: DownloadTaskView;
  /** 当前任务选项 */
  options?: TaskOptions;
  /** 关闭回调 */
  onClose: () => void;
  /** 保存成功回调 */
  onSaved: () => void;
}

/**
 * 做种目标设置对话框
 * @param props 对话框入参
 * @returns 对话框元素
 */
export const SeedTargetDialog: React.FC<SeedTargetDialogProps> = ({
  open,
  task,
  options,
  onClose,
  onSaved,
}: SeedTargetDialogProps) => {
  const { containerId } = useWindowWrapperConfigContext();
  const message = useMessage();
  const [form] = Form.useForm<SeedTargetFormValues>();
  const [saving, setSaving] = useState(false);
  const [, changeOptions] = useChangeTaskOptions({ gid: '', options: {} }, true);

  /** 当前做种目标 */
  const target = useMemo(
    () =>
      parseSeedTargetOptions(
        options as unknown as Record<string, unknown> | undefined,
      ),
    [options],
  );

  // 打开时同步当前目标
  useEffect(() => {
    if (open) {
      form.setFieldsValue({
        seedRatio: target.seedRatio,
        seedTime: target.seedTime,
      });
    }
  }, [form, open, target.seedRatio, target.seedTime]);

  /** 提交做种目标 */
  const handleFinish = useCallback(
    async (values: SeedTargetFormValues): Promise<void> => {
      setSaving(true);
      try {
        await changeOptions({
          data: {
            gid: task.id,
            options: {
              'seed-ratio': String(values.seedRatio ?? 0),
              'seed-time': String(values.seedTime ?? 0),
            },
          },
        });
        message.success(t("Seed target updated"));
        onSaved();
        onClose();
      } catch (error) {
        message.error(
          t("Failed to update seed target: {0}", {
            "0": (error as Error).message || t("Unknown error"),
          }),
        );
      } finally {
        setSaving(false);
      }
    },
    [changeOptions, message, onClose, onSaved, task.id],
  );

  return (
    <Modal
      open={open}
      title={t("Seed target")}
      width="min(420px, calc(100% - 32px))"
      centered
      okText={t("Save")}
      cancelText={t("Cancel")}
      confirmLoading={saving}
      closable={!saving}
      mask={{ closable: !saving }}
      cancelButtonProps={{ disabled: saving }}
      getContainer={() =>
        containerId
          ? (document.getElementById(containerId) as HTMLElement)
          : (document.body as HTMLElement)
      }
      onOk={() => form.submit()}
      onCancel={onClose}
    >
      <Body>
        <Hint>
          {t(
            "Seeding stops automatically when either target is reached. 0 means unlimited.",
          )}
        </Hint>
        <Form<SeedTargetFormValues>
          form={form}
          layout="vertical"
          onFinish={(values) => void handleFinish(values)}
        >
          <Form.Item
            name="seedRatio"
            label={t("Share ratio target")}
            rules={[{ type: 'number', min: SEED_TARGET_LIMITS.seedRatio.min, max: SEED_TARGET_LIMITS.seedRatio.max }]}
          >
            <InputNumber min={0} max={100} step={0.1} />
          </Form.Item>
          <Form.Item
            name="seedTime"
            label={t("Seed time limit (minutes)")}
            rules={[{ type: 'integer', min: SEED_TARGET_LIMITS.seedTime.min, max: SEED_TARGET_LIMITS.seedTime.max }]}
          >
            <InputNumber min={0} max={525600} precision={0} />
          </Form.Item>
        </Form>
      </Body>
    </Modal>
  );
};
