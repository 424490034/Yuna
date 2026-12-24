/**
 * SchedulerTaskEditorModal — 自主任务新建/编辑弹窗
 *
 * 表单包含名称、每日时刻（1-3 个）、站点多选与可选渠道推送目标。
 */

import { useCallback, useEffect, useMemo } from 'react';
import { Button, Form, Input, Select, TimePicker } from 'antd';
import dayjs, { type Dayjs } from 'dayjs';
import { useI18n } from '../../../i18n';
import { SettingsOverlayModal } from '../SettingsOverlayShells';
import type {
  SchedulerPushTargetOption,
  SchedulerTaskSaveInput,
  SchedulerTaskView,
} from './schedulerClient';
import {
  buildTargetKey,
  resolvePushTargetSelection,
} from './schedulerViewModel';

/** 表单值 */
interface EditorFormValues {
  /** 任务名称 */
  name: string;
  /** 每日时刻 */
  times: Dayjs[];
  /** 站点 */
  sites: string[];
  /** 推送目标 key */
  pushTargetKey?: string;
}

/** 弹窗属性 */
export interface SchedulerTaskEditorModalProps {
  /** 是否打开 */
  open: boolean;
  /** 编辑中的任务（空表示新建） */
  task: SchedulerTaskView | null;
  /** 可选推送目标 */
  targets: SchedulerPushTargetOption[];
  /** 保存中 */
  saving: boolean;
  /** 取消 */
  onCancel: () => void;
  /** 提交 */
  onSubmit: (input: SchedulerTaskSaveInput) => void;
}

/** 站点选项 */
function buildSiteOptions(t: (key: string) => string): Array<{ value: string; label: string }> {
  return [
    { value: 'zhihu-hot', label: t('settings.scheduler.siteZhihu') },
    { value: 'bilibili-hot', label: t('settings.scheduler.siteBilibili') },
  ];
}

/** 默认表单值 */
function buildDefaultValues(): EditorFormValues {
  return {
    name: '',
    times: [dayjs().hour(10).minute(0).second(0)],
    sites: ['zhihu-hot'],
  };
}

/** 任务转表单值 */
function buildValuesFromTask(task: SchedulerTaskView): EditorFormValues {
  const times = task.times
    .map((value) => dayjs(`2000-01-01T${value}:00`))
    .filter((value) => value.isValid());
  return {
    name: task.name,
    times: times.length > 0 ? times : buildDefaultValues().times,
    sites: task.sites,
    ...(task.pushTarget ? { pushTargetKey: buildTargetKey(task.pushTarget) } : {}),
  };
}

/** 自主任务编辑弹窗 */
export function SchedulerTaskEditorModal({
  open,
  task,
  targets,
  saving,
  onCancel,
  onSubmit,
}: SchedulerTaskEditorModalProps) {
  const { t } = useI18n();
  const [form] = Form.useForm<EditorFormValues>();
  const siteOptions = useMemo(() => buildSiteOptions(t), [t]);
  const targetOptions = useMemo(() => {
    const options = targets.map((target) => ({
      value: buildTargetKey(target),
      label: target.label,
    }));
    // info 渠道停止时目标不在可选列表，仍保留原目标选项避免编辑时被清空
    const current = task?.pushTarget;
    if (current) {
      const key = buildTargetKey(current);
      if (!options.some((option) => option.value === key)) {
        options.unshift({ value: key, label: current.externalChatId });
      }
    }
    return options;
  }, [targets, task]);

  useEffect(() => {
    if (!open) {
      return;
    }
    form.setFieldsValue(task ? buildValuesFromTask(task) : buildDefaultValues());
  }, [open, task, form]);

  /** 提交表单 */
  const handleFinish = useCallback(
    (values: EditorFormValues) => {
      // info 目标不在当前可选列表（渠道已停止）时保留原目标，避免静默清空
      const pushTarget = resolvePushTargetSelection(
        values.pushTargetKey,
        task?.pushTarget ?? null,
        targets,
      );
      onSubmit({
        ...(task ? { id: task.id } : {}),
        name: values.name.trim(),
        times: values.times.map((value) => value.format('HH:mm')),
        sites: values.sites,
        pushTarget,
      });
    },
    [onSubmit, task, targets],
  );

  /** 保存中拦截关闭：Esc / 遮罩 / 取消均不生效，避免请求中途丢弃 */
  const handleRequestClose = useCallback(() => {
    if (saving) {
      return;
    }
    onCancel();
  }, [saving, onCancel]);

  return (
    <SettingsOverlayModal
      open={open}
      title={task ? t('settings.scheduler.editTitle') : t('settings.scheduler.createTitle')}
      onClose={handleRequestClose}
      onOk={() => form.submit()}
      okText={t('settings.scheduler.save')}
      cancelText={t('common.cancel')}
      okButtonProps={{ autoInsertSpace: false }}
      cancelButtonProps={{ autoInsertSpace: false, disabled: saving }}
      confirmLoading={saving}
      width={640}
    >
      <Form form={form} layout="vertical" onFinish={handleFinish} preserve={false}>
        <Form.Item
          name="name"
          label={t('settings.scheduler.name')}
          rules={[{ required: true, whitespace: true, message: t('settings.scheduler.name') }]}
        >
          <Input
            maxLength={60}
            placeholder={t('settings.scheduler.namePlaceholder')}
          />
        </Form.Item>

        <Form.Item label={t('settings.scheduler.times')}>
          <Form.List
            name="times"
            rules={[
              {
                validator: async (_rule, value: Dayjs[]) => {
                  if (!Array.isArray(value) || value.length === 0) {
                    throw new Error(t('settings.scheduler.timesRequired'));
                  }
                },
              },
            ]}
          >
            {(fields, { add, remove }, { errors }) => (
              <div className="ref-scheduler-time-list">
                {fields.map((field) => (
                  <div className="ref-scheduler-time-row" key={field.key}>
                    <Form.Item
                      name={field.name}
                      rules={[{ required: true, message: t('settings.scheduler.timesRequired') }]}
                      className="ref-scheduler-time-item"
                    >
                      <TimePicker
                        format="HH:mm"
                        minuteStep={5}
                        needConfirm={false}
                        className="ref-scheduler-time-input"
                      />
                    </Form.Item>
                    <Button
                      type="text"
                      danger
                      autoInsertSpace={false}
                      disabled={fields.length <= 1}
                      onClick={() => remove(field.name)}
                    >
                      {t('settings.scheduler.removeTime')}
                    </Button>
                  </div>
                ))}
                <Button
                  type="dashed"
                  autoInsertSpace={false}
                  disabled={fields.length >= 3}
                  onClick={() => add(dayjs().hour(10).minute(0).second(0))}
                >
                  {t('settings.scheduler.addTime')}
                </Button>
                <Form.ErrorList errors={errors} />
              </div>
            )}
          </Form.List>
          <div className="ref-settings-field-hint">{t('settings.scheduler.timesHint')}</div>
        </Form.Item>

        <Form.Item
          name="sites"
          label={t('settings.scheduler.sites')}
          rules={[{ required: true, message: t('settings.scheduler.sitesRequired') }]}
        >
          <Select mode="multiple" options={siteOptions} className="ref-scheduler-select" />
        </Form.Item>
        <div className="ref-settings-field-hint">{t('settings.scheduler.sitesHint')}</div>

        <Form.Item name="pushTargetKey" label={t('settings.scheduler.pushTarget')}>
          <Select
            allowClear
            options={targetOptions}
            placeholder={t('settings.scheduler.pushNone')}
            className="ref-scheduler-select"
          />
        </Form.Item>
        <div className="ref-settings-field-hint">{t('settings.scheduler.pushHint')}</div>
      </Form>
    </SettingsOverlayModal>
  );
}
