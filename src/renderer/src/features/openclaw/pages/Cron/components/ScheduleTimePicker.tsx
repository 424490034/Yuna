/**
 * 24 小时双列时间选择器
 * 左列小时 0-23、右列分钟 0-59，中性灰选中态，展开时选中项滚动到可视区。
 */
import { useState, useEffect, useRef } from 'react';
import { ClockCircleOutlined } from '@ant-design/icons';
import { cn } from '../../../lib/utils';

interface ScheduleTimePickerProps {
  /** 当前值 HH:MM */
  value: string;
  /** 值变更回调 */
  onChange: (next: string) => void;
  /** 测试 id */
  'data-testid'?: string;
}

/** 数字补零为两位字符串 */
function pad2(value: number): string {
  return String(value).padStart(2, '0');
}

export function ScheduleTimePicker({
  value,
  onChange,
  'data-testid': testId,
}: ScheduleTimePickerProps) {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const hourListRef = useRef<HTMLDivElement>(null);
  const minuteListRef = useRef<HTMLDivElement>(null);

  const [hourRaw, minuteRaw] = (value || '09:00').split(':');
  const selectedHour = Math.min(23, Math.max(0, Math.floor(Number(hourRaw) || 0)));
  const selectedMinute = Math.min(59, Math.max(0, Math.floor(Number(minuteRaw) || 0)));

  /* 展开时点击外部关闭 */
  useEffect(() => {
    if (!open) return undefined;
    const handlePointerDown = (event: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', handlePointerDown);
    return () => document.removeEventListener('mousedown', handlePointerDown);
  }, [open]);

  /* 展开时选中项滚动到可视区 */
  useEffect(() => {
    if (!open) return;
    hourListRef.current
      ?.querySelector('[data-selected="true"]')
      ?.scrollIntoView({ block: 'center' });
    minuteListRef.current
      ?.querySelector('[data-selected="true"]')
      ?.scrollIntoView({ block: 'center' });
  }, [open]);

  /* 单元格样式 */
  const cellClass = (active: boolean) =>
    cn(
      'block w-full rounded-md py-1.5 text-center font-mono text-[13px] transition-colors',
      active
        ? 'bg-black/5 dark:bg-white/10 text-foreground font-semibold'
        : 'text-foreground/70 hover:bg-black/5 dark:hover:bg-white/5',
    );

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        data-testid={testId}
        onClick={() => setOpen((prev) => !prev)}
        className="flex h-[44px] w-full items-center justify-between rounded-xl border border-border bg-muted px-3 font-mono text-[13px] text-foreground shadow-sm transition-colors hover:bg-muted"
      >
        <span>
          {pad2(selectedHour)}:{pad2(selectedMinute)}
        </span>
        <ClockCircleOutlined style={{ fontSize: 14 }} className="opacity-50" />
      </button>
      {open && (
        <div className="absolute left-0 top-full z-30 mt-1.5 w-full overflow-hidden rounded-xl border border-border bg-popover shadow-lg">
          <div className="grid grid-cols-2 text-center text-[13px] font-medium text-muted-foreground">
            <div className="border-r border-border py-1.5">时</div>
            <div className="py-1.5">分</div>
          </div>
          <div className="grid grid-cols-2">
            <div
              ref={hourListRef}
              className="max-h-[200px] overflow-y-auto border-r border-border px-1 pb-1"
            >
              {Array.from({ length: 24 }, (_, hour) => (
                <button
                  key={hour}
                  type="button"
                  data-selected={hour === selectedHour}
                  onClick={() => onChange(`${pad2(hour)}:${pad2(selectedMinute)}`)}
                  className={cellClass(hour === selectedHour)}
                >
                  {pad2(hour)}
                </button>
              ))}
            </div>
            <div ref={minuteListRef} className="max-h-[200px] overflow-y-auto px-1 pb-1">
              {Array.from({ length: 60 }, (_, minute) => (
                <button
                  key={minute}
                  type="button"
                  data-selected={minute === selectedMinute}
                  onClick={() => onChange(`${pad2(selectedHour)}:${pad2(minute)}`)}
                  className={cellClass(minute === selectedMinute)}
                >
                  {pad2(minute)}
                </button>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
