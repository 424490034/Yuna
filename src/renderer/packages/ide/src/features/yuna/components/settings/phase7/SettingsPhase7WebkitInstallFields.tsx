/**
 * WebKit 安装卡片的基础输入字段与开关控件。
 */

/** 文本字段参数 */
export interface WebkitInstallFieldProps {
  /** 字段标识 */
  id: string;
  /** 字段标签 */
  label: string;
  /** 字段值 */
  value: string;
  /** 变更回调 */
  onChange: (value: string) => void;
}

/** 开关参数 */
export interface WebkitInstallToggleProps {
  /** 开关标签 */
  label: string;
  /** 是否开启 */
  checked: boolean;
  /** 变更回调 */
  onChange: (checked: boolean) => void;
}

/** 渲染基础文本字段 */
export function WebkitInstallField({ id, label, value, onChange }: WebkitInstallFieldProps) {
  return (
    <div className="ref-settings-field">
      <label className="ref-settings-git-label" htmlFor={id}>
        {label}
      </label>
      <input
        id={id}
        className="ref-settings-a-input-full"
        aria-label={label}
        type="text"
        value={value}
        onChange={(event) => onChange(event.target.value)}
      />
    </div>
  );
}

/** 渲染开关控件 */
export function WebkitInstallToggle({ label, checked, onChange }: WebkitInstallToggleProps) {
  return (
    <div className="ref-settings-field ref-settings-field--toggle">
      <span>{label}</span>
      <button
        type="button"
        className={`ref-settings-toggle ${checked ? 'is-on' : ''}`}
        role="switch"
        aria-label={label}
        aria-checked={checked}
        onClick={() => onChange(!checked)}
      >
        <span className="ref-settings-toggle-knob" />
      </button>
    </div>
  );
}
