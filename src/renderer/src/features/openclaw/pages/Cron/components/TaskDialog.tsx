/**
 * Cron 任务弹框组件
 */
import { useState, useEffect, useRef, useCallback } from 'react';
import {
  CheckCircleOutlined,
  LoadingOutlined,
  DownOutlined,
} from '@ant-design/icons';
import { Modal } from '../../../../../components/Modal';
import { Button } from '../../../components/ui/button';
import { Input } from '../../../components/ui/input';
import { Label } from '../../../components/ui/label';
import { Textarea } from '../../../components/ui/textarea';
import { Switch } from '../../../components/ui/switch';
import { Select } from '../../../components/ui/select';
import { useMessage } from '../../../../../hooks/useMessage';
import { cn } from '../../../lib/utils';
import { useChannelTargets } from '../../../apis/channel';
import { useAgentsStore } from '../../../stores/agents';
import type {
  CronJob,
  CronJobCreateInput,
} from '../../../types/cron';
import { CHANNEL_NAMES, type ChannelType } from '../../../types/channel';
import {
  RECURRENCE_KINDS,
  WEEKDAY_KEYS,
  WEEKDAY_LABELS,
  buildScheduleFromForm,
  computeNextRunPreviewFromForm,
  getOnceWeekdayLabel,
  parseScheduleToForm,
  type RecurrenceKind,
  type ScheduleFormState,
  type ScheduleMode,
} from '../utils/schedule-builder';
import { ScheduleTimePicker } from './ScheduleTimePicker';

const TESTED_CRON_DELIVERY_CHANNELS = new Set<string>([
  'feishu',
  'telegram',
  'qqbot',
  'wecom',
]);

/* 周期类型中文标签 */
const RECURRENCE_LABELS: Record<RecurrenceKind, string> = {
  hourly: '每小时',
  daily: '每天',
  weekdays: '工作日',
  weekly: '每周',
  custom: '自定义',
};

/* 调度模式中文标签 */
const SCHEDULE_MODE_LABELS: Record<ScheduleMode, string> = {
  recurring: '周期执行',
  once: '单次执行',
};

/* 检查是否为支持的渠道类型 */
function isSupportedCronDeliveryChannel(channelType: string): boolean {
  return TESTED_CRON_DELIVERY_CHANNELS.has(channelType);
}

/* 获取渠道显示名称 */
function getChannelDisplayName(value: string): string {
  return value in CHANNEL_NAMES ? CHANNEL_NAMES[value as ChannelType] : value;
}

interface DeliveryChannelAccount {
  accountId: string;
  name: string;
  isDefault: boolean;
}

interface DeliveryChannelGroup {
  channelType: string;
  defaultAccountId: string;
  accounts: DeliveryChannelAccount[];
}

interface ChannelTargetOption {
  value: string;
  label: string;
  kind: 'user' | 'group' | 'channel';
}

interface TaskDialogProps {
  open: boolean;
  job?: CronJob;
  configuredChannels: DeliveryChannelGroup[];
  onClose: () => void;
  onSave: (input: CronJobCreateInput) => Promise<void>;
}

export function TaskDialog({
  open,
  job,
  configuredChannels,
  onClose,
  onSave,
}: TaskDialogProps) {
  const [saving, setSaving] = useState(false);
  const { success, error } = useMessage();
  /* 渠道目标 API hook */
  const [, channelTargetsFetch] = useChannelTargets();
  const channelTargetsFetchRef = useRef(channelTargetsFetch);
  channelTargetsFetchRef.current = channelTargetsFetch;

  const [name, setName] = useState(job?.name || '');
  const [message, setMessage] = useState(job?.message || '');
  /* 关联的 Agent ID */
  const [agentId, setAgentId] = useState(job?.agentId || '');
  /* Agent 列表 */
  const agents = useAgentsStore((state) => state.agents);
  /* 调度表单状态（周期/单次 + 周期类型 + 时间/日期） */
  const [scheduleForm, setScheduleForm] = useState<ScheduleFormState>(() =>
    parseScheduleToForm(job),
  );
  const [enabled, setEnabled] = useState(job?.enabled ?? true);
  const [deliveryMode, setDeliveryMode] = useState<'none' | 'announce'>(
    job?.delivery?.mode === 'announce' ? 'announce' : 'none',
  );
  const [deliveryChannel, setDeliveryChannel] = useState(
    job?.delivery?.channel || '',
  );
  const [deliveryTarget, setDeliveryTarget] = useState(job?.delivery?.to || '');
  const [selectedDeliveryAccountId, setSelectedDeliveryAccountId] = useState(
    job?.delivery?.accountId || '',
  );
  const [channelTargetOptions, setChannelTargetOptions] = useState<
    ChannelTargetOption[]
  >([]);
  const [loadingChannelTargets, setLoadingChannelTargets] = useState(false);
  /* 局部更新调度表单 */
  const updateSchedule = useCallback(
    (patch: Partial<ScheduleFormState>) =>
      setScheduleForm((prev) => ({ ...prev, ...patch })),
    [],
  );
  const schedulePreview = computeNextRunPreviewFromForm(scheduleForm);
  const onceWeekdayLabel = getOnceWeekdayLabel(scheduleForm);
  const selectableChannels = configuredChannels.filter((group) =>
    isSupportedCronDeliveryChannel(group.channelType),
  );
  const availableChannels = selectableChannels.some(
    (group) => group.channelType === deliveryChannel,
  )
    ? selectableChannels
    : deliveryChannel && isSupportedCronDeliveryChannel(deliveryChannel)
      ? [
          ...selectableChannels,
          configuredChannels.find(
            (group) => group.channelType === deliveryChannel,
          ) || {
            channelType: deliveryChannel,
            defaultAccountId: 'default',
            accounts: [],
          },
        ]
      : selectableChannels;
  const effectiveDeliveryChannel =
    deliveryChannel ||
    (deliveryMode === 'announce'
      ? availableChannels[0]?.channelType || ''
      : '');
  const unsupportedDeliveryChannel =
    !!effectiveDeliveryChannel &&
    !isSupportedCronDeliveryChannel(effectiveDeliveryChannel);
  const selectedChannel = availableChannels.find(
    (group) => group.channelType === effectiveDeliveryChannel,
  );
  const deliveryAccountOptions = (selectedChannel?.accounts ?? []).map(
    (account) => ({
      accountId: account.accountId,
      displayName:
        account.accountId === 'default' && account.name === account.accountId
          ? '主账号'
          : account.name,
    }),
  );
  const hasCurrentDeliveryTarget = !!deliveryTarget;
  const currentDeliveryTargetOption = hasCurrentDeliveryTarget
    ? {
        value: deliveryTarget,
        label: `当前目标 (${deliveryTarget})`,
        kind: 'user' as const,
      }
    : null;
  const effectiveDeliveryAccountId =
    selectedDeliveryAccountId ||
    selectedChannel?.defaultAccountId ||
    deliveryAccountOptions[0]?.accountId ||
    '';
  const showsAccountSelector = (selectedChannel?.accounts.length ?? 0) > 0;
  const selectedResolvedAccountId = effectiveDeliveryAccountId || undefined;
  const availableTargetOptions = currentDeliveryTargetOption
    ? [
        currentDeliveryTargetOption,
        ...channelTargetOptions.filter(
          (option) => option.value !== deliveryTarget,
        ),
      ]
    : channelTargetOptions;

  useEffect(() => {
    if (deliveryMode !== 'announce') {
      setSelectedDeliveryAccountId('');
      return;
    }

    if (!selectedDeliveryAccountId && selectedChannel?.defaultAccountId) {
      setSelectedDeliveryAccountId(selectedChannel.defaultAccountId);
    }
  }, [
    deliveryMode,
    selectedChannel?.defaultAccountId,
    selectedDeliveryAccountId,
  ]);

  /* 加载渠道目标选项 */
  useEffect(() => {
    if (
      deliveryMode !== 'announce' ||
      !effectiveDeliveryChannel ||
      unsupportedDeliveryChannel
    ) {
      setChannelTargetOptions([]);
      setLoadingChannelTargets(false);
      return;
    }

    if (showsAccountSelector && !selectedResolvedAccountId) {
      setChannelTargetOptions([]);
      setLoadingChannelTargets(false);
      return;
    }

    setLoadingChannelTargets(true);
    channelTargetsFetchRef
      .current({
        data: {
          channelType: effectiveDeliveryChannel,
          accountId: selectedResolvedAccountId || '',
        },
      })
      .then((res) => {
        const result = res.data;
        if (!result.success) {
          throw new Error(result.error || 'Failed to load channel targets');
        }
        setChannelTargetOptions(result.targets || []);
      })
      .catch((err) => {
        console.warn('Failed to load channel targets:', err);
        setChannelTargetOptions([]);
      })
      .finally(() => {
        setLoadingChannelTargets(false);
      });
  }, [
    deliveryMode,
    effectiveDeliveryChannel,
    selectedResolvedAccountId,
    showsAccountSelector,
    unsupportedDeliveryChannel,
  ]);

  const handleSubmit = async () => {
    if (!name.trim()) {
      error('请输入任务名称');
      return;
    }
    if (!message.trim()) {
      error('请输入消息内容');
      return;
    }

    /* 调度校验：单次任务必须有未来时间，自定义周期必须有 cron 表达式 */
    if (scheduleForm.mode === 'once') {
      const onceDateTime = new Date(
        `${scheduleForm.onceDate}T${scheduleForm.onceTime || '00:00'}`,
      );
      if (!scheduleForm.onceDate || Number.isNaN(onceDateTime.getTime())) {
        error('请选择或输入调度时间');
        return;
      }
      if (onceDateTime.getTime() <= Date.now()) {
        error('所选时间已过去，请选择未来时间');
        return;
      }
    } else if (scheduleForm.recurrence === 'custom' && !scheduleForm.customCron.trim()) {
      error('请选择或输入调度时间');
      return;
    }
    const finalSchedule = buildScheduleFromForm(scheduleForm);

    setSaving(true);
    try {
      const finalDelivery =
        deliveryMode === 'announce'
          ? {
              mode: 'announce' as const,
              channel: effectiveDeliveryChannel.trim(),
              ...(selectedResolvedAccountId
                ? { accountId: effectiveDeliveryAccountId }
                : {}),
              to: deliveryTarget.trim(),
            }
          : { mode: 'none' as const };

      if (finalDelivery.mode === 'announce') {
        if (!finalDelivery.channel) {
          error('请选择推送渠道');
          setSaving(false);
          return;
        }
        if (!isSupportedCronDeliveryChannel(finalDelivery.channel)) {
          error(
            `渠道 ${getChannelDisplayName(finalDelivery.channel)} 不支持定时推送`,
          );
          setSaving(false);
          return;
        }
        if (!finalDelivery.to) {
          error('请选择推送目标');
          setSaving(false);
          return;
        }
      }

      await onSave({
        name: name.trim(),
        message: message.trim(),
        schedule: finalSchedule,
        delivery: finalDelivery,
        agentId: agentId || undefined,
        enabled,
      });
      onClose();
      success(job ? '任务已更新' : '任务已创建');
    } catch (err) {
      error(String(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open={open}
      title={job ? '编辑任务' : '创建任务'}
      footer={
        <div className="flex justify-end gap-3 pt-4">
          <Button
            variant="outline"
            onClick={onClose}
            className="rounded-full px-6 h-[42px] text-[13px] font-semibold border-border bg-transparent hover:bg-muted text-foreground shadow-sm"
          >
            取消
          </Button>
          <Button
            onClick={() => void handleSubmit()}
            disabled={saving}
            className="rounded-full px-6 h-[42px] text-[13px] font-semibold shadow-sm border border-transparent transition-all"
          >
            {saving ? (
              <>
                <LoadingOutlined
                  style={{ fontSize: 16 }}
                  className="mr-2 animate-spin"
                />
                保存中...
              </>
            ) : (
              <>
                <CheckCircleOutlined
                  style={{ fontSize: 16 }}
                  className="mr-2"
                />
                {job ? '保存更改' : '创建任务'}
              </>
            )}
          </Button>
        </div>
      }
      onCancel={onClose}
    >
      <div
        className="space-y-6 p-6"
        style={{ maxHeight: '400px', overflowY: 'auto' }}
      >
        <div className="space-y-2.5">
          <Label
            htmlFor="name"
            className="text-[14px] text-foreground/80 font-bold"
          >
            任务名称
          </Label>
          <Input
            id="name"
            placeholder="输入任务名称"
            value={name}
            onChange={(e) => setName(e.target.value)}
            className="h-[44px] rounded-xl font-mono text-[13px] bg-muted border-border focus-visible:ring-2 focus-visible:ring-primary/50 focus-visible:border-primary shadow-sm transition-all text-foreground placeholder:text-foreground/40"
          />
        </div>

        <div className="space-y-2.5">
          <Label
            htmlFor="message"
            className="text-[14px] text-foreground/80 font-bold"
          >
            消息内容
          </Label>
          <Textarea
            id="message"
            placeholder="输入要发送的消息内容"
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            rows={3}
            className="rounded-xl font-mono text-[13px] bg-muted border-border focus-visible:ring-2 focus-visible:ring-primary/50 focus-visible:border-primary shadow-sm transition-all text-foreground placeholder:text-foreground/40 resize-none"
          />
        </div>

        {/* Agent 选择器 */}
        {agents.length > 1 && (
          <div className="space-y-2.5">
            <Label
              htmlFor="agent-select"
              className="text-[14px] text-foreground/80 font-bold"
            >
              执行 Agent
            </Label>
            <div className="relative">
              <Select
                id="agent-select"
                value={agentId}
                onChange={(event) => setAgentId(event.target.value)}
                className={cn(
                  'h-[44px] rounded-xl border-border bg-background text-[13px] pr-10 [background-image:none] appearance-none',
                )}
              >
                <option value="">默认 Agent</option>
                {agents.map((agent) => (
                  <option key={agent.id} value={agent.id}>
                    {agent.name}
                  </option>
                ))}
              </Select>
              <DownOutlined
                style={{ fontSize: 16 }}
                className="pointer-events-none absolute right-4 top-1/2 -translate-y-1/2 text-muted-foreground"
              />
            </div>
            <p className="text-[12px] text-muted-foreground">
              选择执行此定时任务的 Agent，不选则使用默认 Agent
            </p>
          </div>
        )}

        <div className="space-y-2.5">
          <Label className="text-[14px] text-foreground/80 font-bold">
            调度时间
          </Label>

          {/* 模式 tab：周期执行 / 单次执行 */}
          <div className="inline-flex w-full gap-1 rounded-xl bg-muted p-1">
            {(['recurring', 'once'] as ScheduleMode[]).map((mode) => (
              <button
                key={mode}
                type="button"
                onClick={() => updateSchedule({ mode })}
                className={cn(
                  'flex-1 h-8 rounded-lg text-[13px] font-medium transition-colors',
                  scheduleForm.mode === mode
                    ? 'bg-popover text-foreground shadow-sm'
                    : 'text-muted-foreground hover:text-foreground',
                )}
              >
                {SCHEDULE_MODE_LABELS[mode]}
              </button>
            ))}
          </div>

          {scheduleForm.mode === 'recurring' ? (
            <div className="space-y-2.5">
              {/* 周期类型选择 */}
              <div className="relative">
                <Select
                  value={scheduleForm.recurrence}
                  onChange={(event) =>
                    updateSchedule({ recurrence: event.target.value as RecurrenceKind })
                  }
                  className="h-[44px] rounded-xl border-border bg-background text-[13px] pr-10 [background-image:none] appearance-none"
                >
                  {RECURRENCE_KINDS.map((kind) => (
                    <option key={kind} value={kind}>
                      {RECURRENCE_LABELS[kind]}
                    </option>
                  ))}
                </Select>
                <DownOutlined
                  style={{ fontSize: 16 }}
                  className="pointer-events-none absolute right-4 top-1/2 -translate-y-1/2 text-muted-foreground"
                />
              </div>

              {/* 每小时：分钟选择 */}
              {scheduleForm.recurrence === 'hourly' && (
                <div className="space-y-1.5">
                  <Label className="text-[12px] text-muted-foreground">
                    每小时的第几分钟
                  </Label>
                  <div className="relative">
                    <Select
                      value={String(scheduleForm.hourlyMinute)}
                      onChange={(event) =>
                        updateSchedule({ hourlyMinute: Number(event.target.value) })
                      }
                      className="h-[44px] rounded-xl border-border bg-background text-[13px] pr-10 [background-image:none] appearance-none"
                    >
                      {Array.from({ length: 60 }, (_, minute) => (
                        <option key={minute} value={String(minute)}>
                          {String(minute).padStart(2, '0')} 分
                        </option>
                      ))}
                    </Select>
                    <DownOutlined
                      style={{ fontSize: 16 }}
                      className="pointer-events-none absolute right-4 top-1/2 -translate-y-1/2 text-muted-foreground"
                    />
                  </div>
                </div>
              )}

              {/* 每天/工作日/每周：时间选择器 */}
              {(scheduleForm.recurrence === 'daily'
                || scheduleForm.recurrence === 'weekdays'
                || scheduleForm.recurrence === 'weekly') && (
                <div className="space-y-1.5">
                  <Label className="text-[12px] text-muted-foreground">时间</Label>
                  <ScheduleTimePicker
                    value={scheduleForm.timeOfDay}
                    onChange={(next) => updateSchedule({ timeOfDay: next })}
                  />
                </div>
              )}

              {/* 每周：周天选择 */}
              {scheduleForm.recurrence === 'weekly' && (
                <div className="space-y-1.5">
                  <Label className="text-[12px] text-muted-foreground">星期</Label>
                  <div className="relative">
                    <Select
                      value={String(scheduleForm.weekday)}
                      onChange={(event) =>
                        updateSchedule({ weekday: Number(event.target.value) })
                      }
                      className="h-[44px] rounded-xl border-border bg-background text-[13px] pr-10 [background-image:none] appearance-none"
                    >
                      {WEEKDAY_KEYS.map((key, idx) => (
                        <option key={key} value={String(idx)}>
                          {WEEKDAY_LABELS[key]}
                        </option>
                      ))}
                    </Select>
                    <DownOutlined
                      style={{ fontSize: 16 }}
                      className="pointer-events-none absolute right-4 top-1/2 -translate-y-1/2 text-muted-foreground"
                    />
                  </div>
                </div>
              )}

              {/* 自定义：cron 表达式输入 */}
              {scheduleForm.recurrence === 'custom' && (
                <Input
                  placeholder="输入 Cron 表达式（如：0 9 * * *）"
                  value={scheduleForm.customCron}
                  onChange={(e) => updateSchedule({ customCron: e.target.value })}
                  className="h-[44px] rounded-xl font-mono text-[13px] bg-muted border-border focus-visible:ring-2 focus-visible:ring-primary/50 focus-visible:border-primary shadow-sm transition-all text-foreground placeholder:text-foreground/40"
                />
              )}
            </div>
          ) : (
            <div className="space-y-2.5">
              {/* 单次：日期 + 时间 */}
              <div className="grid grid-cols-2 gap-2">
                <div className="space-y-1.5">
                  <Label className="text-[12px] text-muted-foreground">日期</Label>
                  <Input
                    type="date"
                    value={scheduleForm.onceDate}
                    onChange={(e) => updateSchedule({ onceDate: e.target.value })}
                    className="h-[44px] rounded-xl font-mono text-[13px] bg-muted border-border focus-visible:ring-2 focus-visible:ring-primary/50 focus-visible:border-primary shadow-sm transition-all text-foreground"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label className="text-[12px] text-muted-foreground">时间</Label>
                  <ScheduleTimePicker
                    value={scheduleForm.onceTime}
                    onChange={(next) => updateSchedule({ onceTime: next })}
                  />
                </div>
              </div>
              {onceWeekdayLabel && (
                <p className="text-[12px] text-muted-foreground">{onceWeekdayLabel}</p>
              )}
            </div>
          )}

          {/* 下次运行预览 */}
          <p className="text-[12px] text-muted-foreground/80 font-medium mt-2">
            {schedulePreview ? `下次运行: ${schedulePreview}` : '请选择调度时间'}
          </p>
        </div>

        <div className="space-y-3">
          <div className="space-y-1">
            <Label className="text-[14px] text-foreground/80 font-bold">
              推送设置
            </Label>
            <p className="text-[12px] text-muted-foreground">
              选择是否将任务结果推送到指定渠道
            </p>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <Button
              type="button"
              variant={deliveryMode === 'none' ? 'default' : 'outline'}
              size="sm"
              onClick={() => setDeliveryMode('none')}
              className={cn(
                'justify-start h-auto min-h-12 rounded-xl px-4 py-3 text-left whitespace-normal',
                deliveryMode === 'none'
                  ? 'bg-primary hover:bg-primary/90 text-primary-foreground border-transparent'
                  : 'bg-muted border-border hover:bg-muted text-foreground/80 hover:text-foreground',
              )}
            >
              <div>
                <div className="text-[13px] font-semibold">不推送</div>
                <div className="text-[11px] opacity-80">仅在本地记录</div>
              </div>
            </Button>
            <Button
              type="button"
              variant={deliveryMode === 'announce' ? 'default' : 'outline'}
              size="sm"
              onClick={() => setDeliveryMode('announce')}
              className={cn(
                'justify-start h-auto min-h-12 rounded-xl px-4 py-3 text-left whitespace-normal',
                deliveryMode === 'announce'
                  ? 'bg-primary hover:bg-primary/90 text-primary-foreground border-transparent'
                  : 'bg-muted border-border hover:bg-muted text-foreground/80 hover:text-foreground',
              )}
            >
              <div>
                <div className="text-[13px] font-semibold">推送到渠道</div>
                <div className="text-[11px] opacity-80">
                  发送到飞书/Telegram 等
                </div>
              </div>
            </Button>
          </div>

          {deliveryMode === 'announce' && (
            <div className="space-y-3 rounded-2xl border border-border bg-muted p-4 shadow-sm">
              <div className="space-y-2">
                <Label
                  htmlFor="delivery-channel"
                  className="text-[13px] text-foreground/80 font-bold"
                >
                  推送渠道
                </Label>
                <div className="relative">
                  <Select
                    id="delivery-channel"
                    value={effectiveDeliveryChannel}
                    onChange={(event) => {
                      setDeliveryChannel(event.target.value);
                      setSelectedDeliveryAccountId('');
                      setDeliveryTarget('');
                    }}
                    className={cn(
                      'h-[44px] rounded-xl border-border bg-background text-[13px] pr-10 [background-image:none] appearance-none',
                    )}
                  >
                    <option value="">选择渠道</option>
                    {availableChannels.map((group) => (
                      <option key={group.channelType} value={group.channelType}>
                        {!isSupportedCronDeliveryChannel(group.channelType)
                          ? `${getChannelDisplayName(group.channelType)} (不支持)`
                          : getChannelDisplayName(group.channelType)}
                      </option>
                    ))}
                  </Select>
                  <DownOutlined
                    style={{ fontSize: 16 }}
                    className="pointer-events-none absolute right-4 top-1/2 -translate-y-1/2 text-muted-foreground"
                  />
                </div>
                {availableChannels.length === 0 && (
                  <p className="text-[12px] text-muted-foreground">
                    暂无已配置的渠道
                  </p>
                )}
                {unsupportedDeliveryChannel && (
                  <p className="text-[12px] text-destructive">
                    该渠道不支持定时推送
                  </p>
                )}
                {selectedChannel && (
                  <p className="text-[12px] text-muted-foreground">
                    默认账号: {selectedChannel.defaultAccountId}
                  </p>
                )}
              </div>

              {showsAccountSelector && (
                <div className="space-y-2">
                  <Label
                    htmlFor="delivery-account"
                    className="text-[13px] text-foreground/80 font-bold"
                  >
                    推送账号
                  </Label>
                  <div className="relative">
                    <Select
                      id="delivery-account"
                      value={effectiveDeliveryAccountId}
                      onChange={(event) => {
                        setSelectedDeliveryAccountId(event.target.value);
                        setDeliveryTarget('');
                      }}
                      disabled={deliveryAccountOptions.length === 0}
                      className={cn(
                        'h-[44px] rounded-xl border-border bg-background text-[13px] pr-10 [background-image:none] appearance-none',
                      )}
                    >
                      <option value="">选择推送账号</option>
                      {deliveryAccountOptions.map((option) => (
                        <option key={option.accountId} value={option.accountId}>
                          {option.displayName}
                        </option>
                      ))}
                    </Select>
                    <DownOutlined
                      style={{ fontSize: 16 }}
                      className="pointer-events-none absolute right-4 top-1/2 -translate-y-1/2 text-muted-foreground"
                    />
                  </div>
                  <p className="text-[12px] text-muted-foreground">
                    选择用于发送消息的账号
                  </p>
                </div>
              )}

              <div className="space-y-2">
                <Label
                  htmlFor="delivery-target-select"
                  className="text-[13px] text-foreground/80 font-bold"
                >
                  推送目标
                </Label>
                <div className="relative">
                  <Select
                    id="delivery-target-select"
                    value={deliveryTarget}
                    onChange={(event) => setDeliveryTarget(event.target.value)}
                    disabled={
                      loadingChannelTargets ||
                      availableTargetOptions.length === 0
                    }
                    className={cn(
                      'h-[44px] rounded-xl border-border bg-background text-[13px] pr-10 [background-image:none] appearance-none',
                    )}
                  >
                    <option value="">
                      {loadingChannelTargets ? '加载中...' : '选择推送目标'}
                    </option>
                    {availableTargetOptions.map((option) => (
                      <option key={option.value} value={option.value}>
                        {option.label}
                      </option>
                    ))}
                  </Select>
                  <DownOutlined
                    style={{ fontSize: 16 }}
                    className="pointer-events-none absolute right-4 top-1/2 -translate-y-1/2 text-muted-foreground"
                  />
                </div>
                <p className="text-[12px] text-muted-foreground">
                  {availableTargetOptions.length > 0
                    ? '选择要推送的用户或群组'
                    : '暂无可用的推送目标'}
                </p>
              </div>
            </div>
          )}
        </div>

        <div className="flex items-center justify-between bg-muted p-4 rounded-2xl shadow-sm border border-border">
          <div>
            <Label className="text-[14px] text-foreground/80 font-bold">
              立即启用
            </Label>
            <p className="text-[13px] text-muted-foreground mt-0.5">
              任务创建后立即开始执行
            </p>
          </div>
          <Switch checked={enabled} onCheckedChange={setEnabled} />
        </div>
      </div>
    </Modal>
  );
}
