/**
 * Cron 任务弹框组件
 */
import { useState, useEffect, useLayoutEffect, useRef, useCallback, useMemo } from 'react';
import type { ReactNode } from 'react';
import {
  CheckCircleOutlined,
  LoadingOutlined,
  DownOutlined,
  SearchOutlined,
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
import { useChatStore } from '../../../stores/chat';
import { fetchQuickAccessSkills } from '../../../lib/quick-access-skills';
import type { QuickAccessSkill } from '../../../types/skill';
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
  'wechat',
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

/* 技能 token 范围 */
type SkillTokenRange = { start: number; end: number };

/* 消息框最大高度，超过后内部滚动并同步高亮层滚动 */
const CRON_MESSAGE_MAX_HEIGHT = 200;

/* 生成技能插入前缀：/技能名 + 两个空格（与网关技能 token 语法一致） */
function getSkillPrefix(skillName: string): string {
  return `/${skillName}  `;
}

/* 插入位置前一位非空白时需补空格，避免与已有文本粘连 */
function needsLeadingSkillSpace(value: string, position: number): boolean {
  return position > 0 && !/\s/.test(value[position - 1] ?? '');
}

/* 查找消息中的技能 token 范围（/xxx + 双空格） */
function findSkillTokenRanges(value: string): SkillTokenRange[] {
  const ranges: SkillTokenRange[] = [];
  const skillTokenPattern = /\/[^\s]+ {2}/g;
  let match: RegExpExecArray | null;
  while ((match = skillTokenPattern.exec(value)) !== null) {
    ranges.push({ start: match.index, end: match.index + match[0].length });
  }
  return ranges;
}

/* 技能 token 高亮样式 */
const SKILL_TOKEN_HIGHLIGHT_CLASS =
  'rounded-md bg-skill-bg/14 text-skill-fg [-webkit-box-decoration-break:clone] [box-decoration-break:clone] [text-shadow:0_0_10px_rgba(47,107,255,0.38)] dark:bg-skill-bg/18 dark:text-skill-fg-dark dark:[text-shadow:0_0_12px_rgba(37,99,235,0.42)]';

/* 渲染带高亮的消息文本（与 textarea 透明副本叠加显示） */
function renderHighlightedCronMessage(value: string, tokenRanges: SkillTokenRange[]) {
  if (tokenRanges.length === 0) {
    return (
      <>
        {value}
        {value.endsWith('\n') ? '\n' : '\u200b'}
      </>
    );
  }

  const chunks: ReactNode[] = [];
  let cursor = 0;

  for (const tokenRange of tokenRanges) {
    const token = value.slice(tokenRange.start, tokenRange.end);
    const tokenLabel = token.trimEnd();
    const tokenTrailingSpace = token.slice(tokenLabel.length);

    if (tokenRange.start > cursor) {
      chunks.push(value.slice(cursor, tokenRange.start));
    }
    chunks.push(
      <span
        key={`skill-token-${tokenRange.start}`}
        data-testid="cron-skill-token"
        className={cn('align-baseline', SKILL_TOKEN_HIGHLIGHT_CLASS)}
      >
        {tokenLabel}
      </span>,
      tokenTrailingSpace,
    );
    cursor = tokenRange.end;
  }

  if (cursor < value.length) {
    chunks.push(value.slice(cursor));
  }
  chunks.push('\u200b');
  return <>{chunks}</>;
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

  /* 上次打开状态引用：打开时重置表单，避免连续编辑不同任务残留上一个任务的值 */
  const prevOpenRef = useRef(open);
  useEffect(() => {
    if (prevOpenRef.current === open) return;
    prevOpenRef.current = open;
    if (open) {
      setName(job?.name || '');
      setMessage(job?.message || '');
      setAgentId(
        job?.agentId || useChatStore.getState().currentAgentId || '',
      );
      setScheduleForm(parseScheduleToForm(job));
      setEnabled(job?.enabled ?? true);
      setDeliveryMode(job?.delivery?.mode === 'announce' ? 'announce' : 'none');
      setDeliveryChannel(job?.delivery?.channel || '');
      setDeliveryTarget(job?.delivery?.to || '');
      setSelectedDeliveryAccountId(job?.delivery?.accountId || '');
      setChannelTargetOptions([]);
      setLoadingChannelTargets(false);
      setSaving(false);
      setSkillPickerOpen(false);
      setSkillQuery('');
      setQuickSkills([]);
      setSkillsError(null);
      setSkillsLoading(false);
    }
  }, [open, job]);

  /* 技能选择器状态 */
  const [skillPickerOpen, setSkillPickerOpen] = useState(false);
  const [skillQuery, setSkillQuery] = useState('');
  const [quickSkills, setQuickSkills] = useState<QuickAccessSkill[]>([]);
  const [skillsLoading, setSkillsLoading] = useState(false);
  const [skillsError, setSkillsError] = useState<string | null>(null);
  const messageRef = useRef<HTMLTextAreaElement>(null);
  const messageOverlayRef = useRef<HTMLDivElement>(null);
  const skillPickerRef = useRef<HTMLDivElement>(null);

  /* 选中的 Agent 对象（用于加载其快捷技能） */
  const selectedAgent = useMemo(
    () => agents.find((agent) => agent.id === agentId) ?? null,
    [agents, agentId],
  );
  const skillTokenRanges = useMemo(() => findSkillTokenRanges(message), [message]);
  const filteredQuickSkills = useMemo(() => {
    const query = skillQuery.trim().toLowerCase();
    if (!query) return quickSkills;
    return quickSkills.filter(
      (skill) =>
        skill.name.toLowerCase().includes(query) ||
        skill.description.toLowerCase().includes(query) ||
        skill.sourceLabel.toLowerCase().includes(query),
    );
  }, [quickSkills, skillQuery]);

  /* 按选中 Agent 加载快捷技能 */
  const loadQuickSkills = useCallback(async () => {
    if (!selectedAgent) {
      setQuickSkills([]);
      setSkillsError(null);
      return;
    }
    setSkillsLoading(true);
    setSkillsError(null);
    try {
      const result = await fetchQuickAccessSkills({
        workspace: selectedAgent.workspace,
        agentDir: selectedAgent.agentDir,
      });
      if (!result.success) {
        throw new Error(result.error || '加载技能失败');
      }
      setQuickSkills(result.skills || []);
    } catch (error) {
      setQuickSkills([]);
      setSkillsError(String(error));
    } finally {
      setSkillsLoading(false);
    }
  }, [selectedAgent]);

  /* Agent 变化时清空技能列表，避免展示上一 Agent 的技能 */
  useEffect(() => {
    setSkillPickerOpen(false);
    setSkillQuery('');
    setQuickSkills([]);
    setSkillsError(null);
  }, [agentId]);

  /* 打开选择器时加载技能 */
  useEffect(() => {
    if (!skillPickerOpen) return;
    void loadQuickSkills();
  }, [skillPickerOpen, loadQuickSkills]);

  /* 点击选择器外部时关闭 */
  useEffect(() => {
    if (!skillPickerOpen) return;
    const handlePointerDown = (event: MouseEvent) => {
      if (!skillPickerRef.current?.contains(event.target as Node)) {
        setSkillPickerOpen(false);
      }
    };
    document.addEventListener('mousedown', handlePointerDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
    };
  }, [skillPickerOpen]);

  /* 高亮层跟随 textarea 滚动同步 */
  const syncMessageOverlayScroll = useCallback(() => {
    const textarea = messageRef.current;
    const overlay = messageOverlayRef.current;
    if (!textarea || !overlay) return;
    overlay.scrollTop = textarea.scrollTop;
    overlay.scrollLeft = textarea.scrollLeft;
  }, []);

  /* 消息区高度自适应 + 高亮层滚动条宽度对齐 */
  useLayoutEffect(() => {
    const textarea = messageRef.current;
    if (!textarea) return;
    const previousScrollTop = textarea.scrollTop;
    textarea.style.height = 'auto';
    textarea.style.height = `${Math.min(textarea.scrollHeight, CRON_MESSAGE_MAX_HEIGHT)}px`;
    textarea.scrollTop = previousScrollTop;
    const overlay = messageOverlayRef.current;
    if (overlay) {
      overlay.style.paddingRight = `${Math.max(0, textarea.offsetWidth - textarea.clientWidth)}px`;
    }
    syncMessageOverlayScroll();
  }, [message, open, syncMessageOverlayScroll]);

  /* 移动光标到指定位置 */
  const moveMessageCaretTo = useCallback(
    (position: number) => {
      const textarea = messageRef.current;
      if (!textarea) return;
      textarea.focus();
      textarea.setSelectionRange(position, position);
      syncMessageOverlayScroll();
      requestAnimationFrame(() => {
        messageRef.current?.focus();
        messageRef.current?.setSelectionRange(position, position);
        syncMessageOverlayScroll();
      });
    },
    [syncMessageOverlayScroll],
  );

  /* 光标落入技能 token 内时跳到 token 末尾 */
  const normalizeMessageSelection = useCallback(() => {
    if (skillTokenRanges.length === 0) return;
    const textarea = messageRef.current;
    if (!textarea) return;
    const selectionStart = textarea.selectionStart ?? 0;
    const selectionEnd = textarea.selectionEnd ?? 0;
    if (selectionStart !== selectionEnd) return;
    const tokenRange = skillTokenRanges.find(
      (range) => selectionStart > range.start && selectionStart < range.end,
    );
    if (tokenRange) {
      moveMessageCaretTo(tokenRange.end);
    }
  }, [moveMessageCaretTo, skillTokenRanges]);

  /* 消息框键盘处理：Backspace 整段删除 token、左右键跳过 token、Esc 关闭选择器 */
  const handleMessageKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
      if (e.key === 'Backspace') {
        const textarea = messageRef.current;
        const selectionStart = textarea?.selectionStart ?? 0;
        const selectionEnd = textarea?.selectionEnd ?? 0;
        const tokenRange = skillTokenRanges.find(
          (range) =>
            selectionStart === selectionEnd &&
            selectionStart > range.start &&
            selectionStart <= range.end,
        );
        if (tokenRange) {
          e.preventDefault();
          const nextValue = `${message.slice(0, tokenRange.start)}${message.slice(tokenRange.end)}`;
          setMessage(nextValue);
          moveMessageCaretTo(tokenRange.start);
          return;
        }
      }
      if (e.key === 'ArrowLeft' && skillTokenRanges.length > 0) {
        const textarea = messageRef.current;
        const selectionStart = textarea?.selectionStart ?? 0;
        const selectionEnd = textarea?.selectionEnd ?? 0;
        const tokenRange = skillTokenRanges.find(
          (range) =>
            selectionStart === selectionEnd && selectionStart === range.end,
        );
        if (tokenRange) {
          e.preventDefault();
          moveMessageCaretTo(tokenRange.start);
          return;
        }
      }
      if (e.key === 'ArrowRight' && skillTokenRanges.length > 0) {
        const textarea = messageRef.current;
        const selectionStart = textarea?.selectionStart ?? 0;
        const selectionEnd = textarea?.selectionEnd ?? 0;
        const tokenRange = skillTokenRanges.find(
          (range) =>
            selectionStart === selectionEnd && selectionStart === range.start,
        );
        if (tokenRange) {
          e.preventDefault();
          moveMessageCaretTo(tokenRange.end);
          return;
        }
      }
      if (e.key === 'Escape' && skillPickerOpen) {
        e.preventDefault();
        setSkillPickerOpen(false);
      }
    },
    [message, moveMessageCaretTo, skillPickerOpen, skillTokenRanges],
  );

  /* 插入技能 token 到消息中 */
  const handleInsertSkill = useCallback(
    (skill: QuickAccessSkill) => {
      const textarea = messageRef.current;
      const nextToken = getSkillPrefix(skill.name);
      const selectionStart = textarea?.selectionStart ?? message.length;
      const selectionEnd = textarea?.selectionEnd ?? message.length;
      const leadingSpace = needsLeadingSkillSpace(message, selectionStart)
        ? ' '
        : '';
      const nextValue = `${message.slice(0, selectionStart)}${leadingSpace}${nextToken}${message.slice(selectionEnd)}`;
      setMessage(nextValue);
      setSkillPickerOpen(false);
      setSkillQuery('');
      requestAnimationFrame(() => {
        messageRef.current?.focus();
        const cursorPosition =
          selectionStart + leadingSpace.length + nextToken.length;
        messageRef.current?.setSelectionRange(cursorPosition, cursorPosition);
        syncMessageOverlayScroll();
      });
    },
    [message, syncMessageOverlayScroll],
  );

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
          <div className="relative rounded-xl border border-border bg-muted px-3 pt-2.5 pb-1.5 shadow-sm transition-all focus-within:ring-2 focus-within:ring-primary/50 focus-within:border-primary">
            {/* 文本行：技能 token 高亮层 + 透明 textarea 叠加 */}
            <div className="relative">
              {skillTokenRanges.length > 0 && (
                <div
                  aria-hidden="true"
                  ref={messageOverlayRef}
                  data-testid="cron-message-highlight"
                  className="pointer-events-none absolute inset-0 z-20 overflow-hidden whitespace-pre-wrap break-words font-mono text-[13px] leading-[18px] text-foreground"
                >
                  {renderHighlightedCronMessage(message, skillTokenRanges)}
                </div>
              )}
              <Textarea
                id="message"
                ref={messageRef}
                placeholder="输入要发送的消息内容"
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                onKeyDown={handleMessageKeyDown}
                onSelect={normalizeMessageSelection}
                onClick={normalizeMessageSelection}
                onScroll={syncMessageOverlayScroll}
                rows={3}
                style={{ maxHeight: CRON_MESSAGE_MAX_HEIGHT }}
                className={cn(
                  'relative min-h-[60px] w-full resize-none border-0 bg-transparent p-0 font-mono text-[13px] leading-[18px] text-foreground placeholder:text-foreground/40 shadow-none focus-visible:ring-0 focus-visible:ring-offset-0 [scrollbar-gutter:stable]',
                  skillTokenRanges.length > 0
                    ? 'z-0 text-transparent caret-foreground selection:bg-primary/20'
                    : 'z-10',
                )}
              />
            </div>

            {/* 操作行：技能选择器按钮 */}
            <div className="mt-1.5 flex items-center gap-1">
              <div ref={skillPickerRef} className="relative shrink-0">
                <button
                  type="button"
                  data-testid="cron-skill-button"
                  onClick={() => setSkillPickerOpen((isOpen) => !isOpen)}
                  title="插入技能"
                  className={cn(
                    'inline-flex h-8 items-center gap-1 rounded-lg px-1.5 text-[12px] font-medium text-muted-foreground transition-colors hover:bg-transparent hover:text-foreground focus-visible:outline-none focus-visible:ring-0',
                    skillPickerOpen && 'text-foreground',
                  )}
                >
                  <span>插入技能</span>
                  <DownOutlined
                    className={cn(
                      'text-[12px] transition-transform',
                      skillPickerOpen && 'rotate-180',
                    )}
                  />
                </button>
                {skillPickerOpen && (
                  <div className="absolute left-0 top-full z-30 mt-2 w-80 overflow-hidden rounded-2xl border border-border bg-surface-modal p-1.5 shadow-xl">
                    <div className="flex items-center gap-2 rounded-xl border border-border bg-black/[0.03] px-3 py-2 dark:bg-white/[0.04]">
                      <SearchOutlined
                        className="text-[14px] text-muted-foreground"
                      />
                      <input
                        value={skillQuery}
                        onChange={(event) => setSkillQuery(event.target.value)}
                        placeholder="搜索技能..."
                        className="w-full bg-transparent text-[12px] outline-none placeholder:text-muted-foreground/70"
                        autoFocus
                      />
                    </div>
                    <div className="px-3 py-2 text-[11px] font-medium text-muted-foreground/80">
                      {selectedAgent
                        ? `为 ${selectedAgent.name} 插入技能`
                        : '选择 Agent 后可用'}
                    </div>
                    <div className="max-h-64 overflow-y-auto">
                      {skillsLoading ? (
                        <div className="px-3 py-4 text-[12px] text-muted-foreground">
                          加载技能中...
                        </div>
                      ) : skillsError ? (
                        <div className="px-3 py-4 text-[12px] text-destructive">
                          {skillsError}
                        </div>
                      ) : filteredQuickSkills.length === 0 ? (
                        <div className="px-3 py-4 text-[12px] text-muted-foreground">
                          暂无可用技能
                        </div>
                      ) : (
                        filteredQuickSkills.map((skill) => (
                          <button
                            key={`${skill.source}:${skill.name}`}
                            type="button"
                            data-testid={`cron-skill-option-${skill.name}`}
                            onClick={() => handleInsertSkill(skill)}
                            title={skill.description}
                            className="flex w-full items-center justify-between gap-3 rounded-xl px-3 py-2 text-left transition-colors hover:bg-black/5 dark:hover:bg-white/5"
                          >
                            <div className="min-w-0">
                              <div className="truncate text-[12px] font-semibold text-foreground">
                                <span className="font-mono">/{skill.name}</span>
                              </div>
                              <div className="truncate text-[11px] text-muted-foreground">
                                {skill.description}
                              </div>
                            </div>
                            <span className="rounded-full border border-border bg-black/[0.03] px-2 py-0.5 text-[10px] font-medium text-muted-foreground dark:bg-white/[0.04]">
                              {skill.sourceLabel}
                            </span>
                          </button>
                        ))
                      )}
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>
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
