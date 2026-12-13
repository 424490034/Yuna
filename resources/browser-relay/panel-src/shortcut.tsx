// info 快捷指令编辑面板：名称、提示词与定时字段；保存后由后台闹钟调度
import { Ellipsis, Trash2 } from 'lucide-react';
import type { ReactNode } from 'react';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { Schedule, Shortcut } from './types';
import { isoDate, MONTHS, nextRunLabel, parseTime, QUARTER_HOURS, WEEKDAYS } from './schedule';
import { createId, sanitizeShortcutName } from './storage';
import { Menu, Sheet, Toggle, useEscape, useOutsidePress } from './ui';

/** 编辑器打开时的初始数据：已有快捷指令，或新指令种子 */
export interface ShortcutDraft {
  existing: Shortcut | null;
  name: string;
  prompt: string;
  startUrl: string;
  /** 打开时定时开关是否开启（来自斜杠菜单 Schedule…） */
  scheduled: boolean;
}

/** 重复方式 */
type Recurrence = Schedule['kind'];
/** 星期取值 */
type Weekday = Extract<Schedule, { kind: 'weekly' }>['weekday'];
/** 全部星期值 */
const WEEKDAY_VALUES: readonly Weekday[] = [0, 1, 2, 3, 4, 5, 6];

/** 重复方式选项 */
const RECURRENCES: { kind: Recurrence; label: string }[] = [
  { kind: 'once', label: '一次' },
  { kind: 'daily', label: '每天' },
  { kind: 'weekly', label: '每周' },
  { kind: 'monthly', label: '每月' },
  { kind: 'yearly', label: '每年' },
];

/**
 * 时间输入：接受 12/24 小时写法，并提供每刻钟候选
 * @param props 值、变更与非法标志
 */
function TimeField(props: { value: string; onChange(value: string): void; invalid: boolean }): ReactNode {
  const [text, setText] = useState(props.value);
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement | null>(null);
  useEffect(() => setText(props.value), [props.value]);
  useOutsidePress(ref, open, () => setOpen(false));
  useEscape(open, () => setOpen(false));
  // info 打开时滚动到与当前输入最接近的刻钟
  const typed = parseTime(text) ?? '09:00';
  const nearest = `${typed.slice(0, 3)}${String(Math.floor(Number(typed.slice(3)) / 15) * 15).padStart(2, '0')}`;
  useEffect(() => {
    if (open) {
      ref.current?.querySelector('[data-nearest]')?.scrollIntoView({ block: 'center' });
    }
  }, [open]);
  /** 提交输入 */
  const commit = (raw: string): void => {
    const parsed = parseTime(raw);
    props.onChange(parsed ?? raw);
    if (parsed !== null) {
      setText(parsed);
    }
  };
  return (
    <div className="relay-time" ref={ref}>
      <input
        className={`relay-field${props.invalid ? ' is-invalid' : ''}`}
        value={text}
        inputMode="numeric"
        placeholder="09:00"
        aria-label="时间"
        aria-invalid={props.invalid}
        onFocus={() => setOpen(true)}
        onChange={(event) => setText(event.target.value)}
        onBlur={(event) => commit(event.target.value)}
        onKeyDown={(event) => {
          if (event.key !== 'Enter') {
            return;
          }
          event.preventDefault();
          commit(event.currentTarget.value);
          setOpen(false);
        }}
      />
      {open ? (
        <div className="relay-time-list" role="listbox">
          {QUARTER_HOURS.map((option) => (
            <button
              key={option}
              type="button"
              role="option"
              aria-selected={option === props.value}
              className="relay-time-option"
              data-nearest={option === nearest || undefined}
              // info 用 mousedown：避免输入框 blur 先关闭列表
              onMouseDown={(event) => {
                event.preventDefault();
                props.onChange(option);
                setText(option);
                setOpen(false);
              }}
            >
              {option}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}

/** 快捷指令编辑面板属性 */
export interface ShortcutSheetProps {
  draft: ShortcutDraft;
  /** 已被其它快捷指令占用的名称 */
  taken: readonly string[];
  models: readonly { key: string; name: string }[];
  defaultCwd: string;
  onSave(shortcut: Shortcut): void;
  onDelete(shortcut: Shortcut): void;
  onClose(): void;
}

/** 快捷指令编辑面板 */
export function ShortcutSheet(props: ShortcutSheetProps): ReactNode {
  const { draft } = props;
  const existing = draft.existing;
  const initial = existing?.schedule;
  const tomorrow = useMemo(() => isoDate(new Date(Date.now() + 86_400_000)), []);

  const [name, setName] = useState(draft.name);
  const [prompt, setPrompt] = useState(draft.prompt);
  const [startUrl, setStartUrl] = useState(draft.startUrl);
  const [scheduled, setScheduled] = useState(draft.scheduled || initial !== undefined);
  const [kind, setKind] = useState<Recurrence>(initial?.kind ?? 'daily');
  const [time, setTime] = useState(initial?.time ?? '09:00');
  const [date, setDate] = useState(initial?.kind === 'once' ? initial.date : tomorrow);
  const [weekday, setWeekday] = useState<Weekday>(initial?.kind === 'weekly' ? initial.weekday : 1);
  const [day, setDay] = useState(initial?.kind === 'monthly' || initial?.kind === 'yearly' ? initial.day : 1);
  const [month, setMonth] = useState(initial?.kind === 'yearly' ? initial.month : 1);
  const [model, setModel] = useState(existing?.model ?? '');
  const [cwd, setCwd] = useState(existing?.cwd ?? '');
  const [menu, setMenu] = useState(false);
  const [tried, setTried] = useState(false);

  const promptRef = useRef<HTMLTextAreaElement | null>(null);
  useEffect(() => {
    const area = promptRef.current;
    if (area === null) {
      return;
    }
    area.style.setProperty('height', '0px');
    area.style.setProperty('height', `${Math.max(96, Math.min(220, area.scrollHeight + 2))}px`);
  }, [prompt]);

  const validTime = parseTime(time);
  const schedule = useMemo((): Schedule | null => {
    if (validTime === null) {
      return null;
    }
    switch (kind) {
      case 'once':
        return /^\d{4}-\d{2}-\d{2}$/.test(date) ? { kind, date, time: validTime } : null;
      case 'daily':
        return { kind, time: validTime };
      case 'weekly':
        return { kind, weekday, time: validTime };
      case 'monthly':
        return day >= 1 && day <= 31 ? { kind, day, time: validTime } : null;
      case 'yearly':
        return day >= 1 && day <= 31 && month >= 1 && month <= 12 ? { kind, month, day, time: validTime } : null;
      default:
        return null;
    }
  }, [kind, date, weekday, day, month, validTime]);

  const nameError = name === '' ? '请填写名称' : props.taken.includes(name) ? `/${name} 已存在` : null;
  const promptError = prompt.trim() === '' ? '请填写要发送的提示词' : null;
  const scheduleError = scheduled && schedule === null ? '请选择合法的日期与时间' : null;
  const next = scheduled && schedule !== null ? nextRunLabel(schedule, Date.now()) : null;

  /** 校验并保存 */
  const save = (): void => {
    setTried(true);
    if (nameError !== null || promptError !== null || scheduleError !== null) {
      return;
    }
    const base: Shortcut = existing ?? { id: createId(), name, prompt, uses: 0, createdAt: Date.now() };
    const saved: Shortcut = { ...base, name, prompt: prompt.trim() };
    const url = startUrl.trim();
    if (url === '') {
      delete saved.startUrl;
    } else {
      saved.startUrl = /^[a-z][a-z0-9+.-]*:/i.test(url) ? url : `https://${url}`;
    }
    if (scheduled && schedule !== null) {
      saved.schedule = schedule;
    } else {
      delete saved.schedule;
    }
    // info 运行时间由后台维护：清掉旧值，让后台按新计划重新计算
    delete saved.nextRunAt;
    if (model === '') {
      delete saved.model;
    } else {
      saved.model = model;
    }
    if (cwd.trim() === '') {
      delete saved.cwd;
    } else {
      saved.cwd = cwd.trim();
    }
    props.onSave(saved);
  };

  const modelOptions = useMemo(() => {
    const options = props.models.map((option) => ({ value: option.key, label: option.name }));
    if (model !== '' && !options.some((option) => option.value === model)) {
      options.unshift({ value: model, label: model });
    }
    return options;
  }, [props.models, model]);

  return (
    <Sheet
      title={existing === null ? '新建快捷指令' : '编辑快捷指令'}
      onClose={props.onClose}
      onSubmit={save}
      footer={
        <>
          {existing !== null ? (
            <span className="relay-pop-anchor relay-sheet-foot-left">
              <button type="button" className="relay-icon-btn" aria-label="更多" title="更多" onClick={() => setMenu((open) => !open)}>
                <Ellipsis size={16} />
              </button>
              {menu ? (
                <Menu
                  className="relay-pop relay-pop-above-left"
                  autoFocus
                  onClose={() => setMenu(false)}
                  entries={[
                    {
                      kind: 'item',
                      id: 'delete',
                      label: '删除快捷指令',
                      danger: true,
                      icon: <Trash2 size={14} />,
                      onSelect: () => props.onDelete(existing),
                    },
                  ]}
                />
              ) : null}
            </span>
          ) : null}
          <button type="button" className="relay-button" onClick={props.onClose}>
            取消
          </button>
          <button type="button" className="relay-button relay-button-primary" onClick={save}>
            保存
          </button>
        </>
      }
    >
      <label className="relay-form-row">
        <span className="relay-form-label">名称</span>
        <span className={`relay-prefixed${tried && nameError !== null ? ' is-invalid' : ''}`}>
          <span className="relay-prefix">/</span>
          <input
            data-autofocus
            value={name}
            placeholder="morning-triage"
            spellCheck={false}
            autoCapitalize="off"
            onChange={(event) => setName(sanitizeShortcutName(event.target.value))}
          />
        </span>
        {tried && nameError !== null ? <span className="relay-form-error">{nameError}</span> : null}
      </label>
      <label className="relay-form-row">
        <span className="relay-form-label">提示词</span>
        <textarea
          ref={promptRef}
          className={`relay-field relay-prompt-area${tried && promptError !== null ? ' is-invalid' : ''}`}
          value={prompt}
          placeholder="要让助手做什么？"
          onChange={(event) => setPrompt(event.target.value)}
        />
        {tried && promptError !== null ? <span className="relay-form-error">{promptError}</span> : null}
      </label>
      <label className="relay-form-row">
        <span className="relay-form-label">起始网址</span>
        <input
          className="relay-field"
          value={startUrl}
          placeholder="https://…（可选）"
          inputMode="url"
          spellCheck={false}
          onChange={(event) => setStartUrl(event.target.value)}
        />
      </label>
      <div className="relay-form-row relay-form-row-inline">
        <span className="relay-form-label">定时运行</span>
        <Toggle checked={scheduled} onChange={setScheduled} label="定时运行" />
      </div>
      {scheduled ? (
        <div className="relay-schedule">
          <div className="relay-schedule-grid">
            <select
              className="relay-field"
              aria-label="重复"
              value={kind}
              onChange={(event) => {
                const picked = RECURRENCES.find((option) => option.kind === event.target.value);
                if (picked !== undefined) {
                  setKind(picked.kind);
                }
              }}
            >
              {RECURRENCES.map((option) => (
                <option key={option.kind} value={option.kind}>
                  {option.label}
                </option>
              ))}
            </select>
            {kind === 'once' ? (
              <input type="date" className="relay-field" aria-label="日期" value={date} onChange={(event) => setDate(event.target.value)} />
            ) : null}
            {kind === 'weekly' ? (
              <select
                className="relay-field"
                aria-label="星期"
                value={weekday}
                onChange={(event) => setWeekday(WEEKDAY_VALUES[event.target.selectedIndex] ?? 1)}
              >
                {WEEKDAY_VALUES.map((value) => (
                  <option key={value} value={value}>
                    {WEEKDAYS[value]}
                  </option>
                ))}
              </select>
            ) : null}
            {kind === 'yearly' ? (
              <select className="relay-field" aria-label="月份" value={month} onChange={(event) => setMonth(Number(event.target.value))}>
                {MONTHS.map((label, index) => (
                  <option key={label} value={index + 1}>
                    {label}
                  </option>
                ))}
              </select>
            ) : null}
            {kind === 'monthly' || kind === 'yearly' ? (
              <select className="relay-field" aria-label="日" value={day} onChange={(event) => setDay(Number(event.target.value))}>
                {Array.from({ length: 31 }, (_, index) => (
                  <option key={index + 1} value={index + 1}>
                    {index + 1}
                  </option>
                ))}
              </select>
            ) : null}
            <TimeField value={time} onChange={setTime} invalid={validTime === null} />
          </div>
          <div className="relay-schedule-grid">
            <select className="relay-field" aria-label="模型" value={model} onChange={(event) => setModel(event.target.value)}>
              <option value="">默认模型</option>
              {modelOptions.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
            <input
              className="relay-field relay-field-mono"
              aria-label="工作目录"
              value={cwd}
              placeholder={props.defaultCwd}
              spellCheck={false}
              onChange={(event) => setCwd(event.target.value)}
            />
          </div>
          {tried && scheduleError !== null ? (
            <span className="relay-form-error">{scheduleError}</span>
          ) : (
            <span className="relay-next-run">{next ?? (schedule === null ? '输入时间，如 9am 或 21:15' : '该时间已过')}</span>
          )}
        </div>
      ) : null}
    </Sheet>
  );
}
