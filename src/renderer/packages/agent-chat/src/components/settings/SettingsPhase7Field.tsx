/**
 * 七期设置单个字段：开关、数字与枚举控件及就地校验错误。
 */

import type {
  Phase7SettingValue,
  Phase7SettingsField,
} from '../../vendor/renderer/src/services/phase7SettingsModel';

/** 字段组件属性 */
interface SettingsPhase7FieldProps {
  /** 字段定义 */
  field: Phase7SettingsField;
  /** 当前值 */
  value: Phase7SettingValue | undefined;
  /** 校验错误 */
  error?: string;
  /** 是否禁用交互 */
  disabled: boolean;
  /** 字段值变更 */
  onValueChange: (path: string, value: Phase7SettingValue) => void;
}

/** 生成数值边界与单位说明 */
function formatBoundHint(field: Phase7SettingsField): string {
  // 数值边界
  const bounds = field.bounds;
  if (!bounds) {
    return '';
  }
  // 单位后缀
  const unit = field.unit ? ` ${field.unit}` : '';
  return `范围 ${bounds.min} – ${bounds.max}${unit}`;
}

/** 字段错误提示 */
function FieldError({ message }: { message?: string }) {
  if (!message) {
    return null;
  }
  return (
    <span className="ref-settings-field-hint is-error" role="alert">
      {message}
    </span>
  );
}

/** 渲染单个七期设置字段 */
export function SettingsPhase7Field({
  field,
  value,
  error,
  disabled,
  onValueChange,
}: SettingsPhase7FieldProps) {
  // 控件 DOM id
  const controlId = `phase7-${field.path.replace('.', '-')}`;

  if (field.kind === 'boolean') {
    // 开关当前状态
    const checked = value === true;
    return (
      <div className="ref-settings-field-row">
        <div>
          <div className="ref-settings-git-label">{field.label}</div>
          <p className="ref-settings-field-hint">{field.description}</p>
          <FieldError message={error} />
        </div>
        <button
          type="button"
          className={`ref-settings-toggle ${checked ? 'is-on' : ''}`}
          role="switch"
          aria-checked={checked}
          aria-label={field.label}
          disabled={disabled}
          onClick={() => onValueChange(field.path, !checked)}
        >
          <span className="ref-settings-toggle-knob" />
        </button>
      </div>
    );
  }

  if (field.kind === 'enum') {
    return (
      <label className="ref-settings-field" htmlFor={controlId}>
        <span className="ref-settings-git-label">{field.label}</span>
        <select
          id={controlId}
          className="ref-settings-native-select ref-settings-a-input-full"
          aria-label={field.label}
          value={String(value ?? '')}
          disabled={disabled}
          onChange={(event) => onValueChange(field.path, event.target.value)}
        >
          {field.options?.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
        <span className="ref-settings-field-hint">{field.description}</span>
        <FieldError message={error} />
      </label>
    );
  }

  // 数字输入展示值（非法数字不展示）
  const numberValue =
    typeof value === 'number' && Number.isFinite(value) ? String(value) : '';

  return (
    <label className="ref-settings-field" htmlFor={controlId}>
      <span className="ref-settings-git-label">{field.label}</span>
      <input
        id={controlId}
        type="number"
        className="ref-settings-a-input-full"
        aria-label={field.label}
        value={numberValue}
        min={field.bounds?.min}
        max={field.bounds?.max}
        disabled={disabled}
        onChange={(event) => onValueChange(field.path, Number(event.target.value))}
      />
      <span className="ref-settings-field-hint">{field.description}</span>
      <span className="ref-settings-field-hint">{formatBoundHint(field)}</span>
      <FieldError message={error} />
    </label>
  );
}
