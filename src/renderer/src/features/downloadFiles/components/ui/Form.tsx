import React from 'react';
import styled, { css } from 'styled-components';
import { DownloaderTheme } from '../../styles/tokens';

/** 输入框尺寸 */
export type DownloaderInputSize = 'sm' | 'md';

/** 输入框属性 */
export interface DownloaderInputProps
  extends React.InputHTMLAttributes<HTMLInputElement> {
  /** 尺寸 */
  sizeVariant?: DownloaderInputSize;
  /** 是否错误 */
  invalid?: boolean;
}

/** 尺寸样式 */
const inputSizeStyles = {
  sm: css`
    height: 34px;
    padding: 0 12px;
    font-size: ${DownloaderTheme.fontSize.small};
  `,
  md: css`
    height: 40px;
    padding: 0 14px;
    font-size: ${DownloaderTheme.fontSize.body};
  `,
} as const;

/** 输入框根元素 */
const InputRoot = styled.input<{
  $size: DownloaderInputSize;
  $invalid?: boolean;
}>`
  width: 100%;
  min-width: 0;
  border-radius: 6px;
  border: 1px solid var(--dl-input);
  background: transparent;
  color: var(--dl-foreground);
  outline: none;
  ${(props) => inputSizeStyles[props.$size]}
  border-color: ${(props) =>
    props.$invalid ? 'var(--dl-destructive)' : 'var(--dl-input)'};

  &::placeholder {
    color: var(--dl-muted-foreground);
  }

  &:focus-visible {
    border-color: var(--dl-focus-ring);
    box-shadow: 0 0 0 2px color-mix(in srgb, var(--dl-focus-ring) 30%, transparent);
  }

  &:disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }
`;

/**
 * 下载中心输入框
 * @param props 输入框属性
 * @returns 输入框元素
 */
export const DownloaderInput = React.forwardRef<
  HTMLInputElement,
  DownloaderInputProps
>(({ sizeVariant = 'sm', invalid = false, ...rest }, ref) => {
  return <InputRoot ref={ref} $size={sizeVariant} $invalid={invalid} {...rest} />;
});

DownloaderInput.displayName = 'DownloaderInput';

/** 文本域属性 */
export interface DownloaderTextareaProps
  extends React.TextareaHTMLAttributes<HTMLTextAreaElement> {
  /** 是否错误 */
  invalid?: boolean;
}

/** 文本域根元素 */
const TextareaRoot = styled.textarea<{ $invalid?: boolean }>`
  width: 100%;
  min-width: 0;
  min-height: 88px;
  padding: 10px 12px;
  border-radius: 6px;
  border: 1px solid
    ${(props) =>
      props.$invalid ? 'var(--dl-destructive)' : 'var(--dl-input)'};
  background: transparent;
  color: var(--dl-foreground);
  font-size: ${DownloaderTheme.fontSize.small};
  line-height: 1.6;
  outline: none;
  resize: vertical;

  &::placeholder {
    color: var(--dl-muted-foreground);
  }

  &:focus-visible {
    border-color: var(--dl-focus-ring);
    box-shadow: 0 0 0 2px color-mix(in srgb, var(--dl-focus-ring) 30%, transparent);
  }
`;

/**
 * 下载中心文本域
 * @param props 文本域属性
 * @returns 文本域元素
 */
export const DownloaderTextarea = React.forwardRef<
  HTMLTextAreaElement,
  DownloaderTextareaProps
>(({ invalid = false, ...rest }, ref) => {
  return <TextareaRoot ref={ref} $invalid={invalid} {...rest} />;
});

DownloaderTextarea.displayName = 'DownloaderTextarea';

/** 原生下拉属性 */
export interface DownloaderSelectProps
  extends React.SelectHTMLAttributes<HTMLSelectElement> {
  /** 选项列表 */
  options: Array<{ label: string; value: string }>;
}

/** 原生下拉根元素 */
const SelectRoot = styled.select`
  height: 34px;
  min-width: 0;
  padding: 0 10px;
  border-radius: 6px;
  border: 1px solid var(--dl-input);
  background: var(--dl-background);
  color: var(--dl-foreground);
  font-size: ${DownloaderTheme.fontSize.small};
  outline: none;
  cursor: pointer;

  &:focus-visible {
    border-color: var(--dl-focus-ring);
  }
`;

/**
 * 下载中心原生下拉
 * @param props 下拉属性
 * @returns 下拉元素
 */
export const DownloaderSelect: React.FC<DownloaderSelectProps> = ({
  options,
  ...rest
}: DownloaderSelectProps) => {
  return (
    <SelectRoot {...rest}>
      {options.map((option) => (
        <option key={option.value} value={option.value}>
          {option.label}
        </option>
      ))}
    </SelectRoot>
  );
};

/** 开关属性 */
export interface DownloaderSwitchProps {
  /** 是否选中 */
  checked: boolean;
  /** 变更回调 */
  onChange: (checked: boolean) => void;
  /** 是否禁用 */
  disabled?: boolean;
  /** 无障碍标签 */
  ariaLabel?: string;
}

/** 开关根元素 */
const SwitchRoot = styled.button<{ $checked: boolean }>`
  position: relative;
  width: 38px;
  height: 22px;
  flex-shrink: 0;
  border: 1px solid transparent;
  border-radius: 999px;
  background: ${(props) => (props.$checked ? 'var(--dl-accent-strong)' : 'var(--dl-input)')};
  cursor: pointer;
  transition: background-color 120ms ease;
  outline: none;

  &:focus-visible {
    box-shadow: 0 0 0 2px var(--dl-focus-ring);
  }

  &:disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }
`;

/** 开关滑块 */
const SwitchThumb = styled.span<{ $checked: boolean }>`
  position: absolute;
  top: 1px;
  left: ${(props) => (props.$checked ? '17px' : '1px')};
  width: 18px;
  height: 18px;
  border-radius: 50%;
  background: ${(props) =>
    props.$checked
      ? 'var(--dl-primary-foreground)'
      : 'var(--dl-background)'};
  box-shadow: 0 1px 2px rgb(0 0 0 / 20%);
  transition: left 120ms ease;
`;

/**
 * 下载中心开关
 * @param props 开关属性
 * @returns 开关元素
 */
export const DownloaderSwitch: React.FC<DownloaderSwitchProps> = ({
  checked,
  onChange,
  disabled = false,
  ariaLabel,
}: DownloaderSwitchProps) => {
  return (
    <SwitchRoot
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={ariaLabel}
      $checked={checked}
      disabled={disabled}
      onClick={() => onChange(!checked)}
    >
      <SwitchThumb $checked={checked} />
    </SwitchRoot>
  );
};

/** 复选框属性 */
export interface DownloaderCheckboxProps
  extends Omit<React.InputHTMLAttributes<HTMLInputElement>, 'type'> {
  /** 无障碍标签 */
  ariaLabel?: string;
}

/** 复选框根元素 */
const CheckboxInput = styled.input`
  width: 16px;
  height: 16px;
  accent-color: var(--dl-primary);
  cursor: pointer;
`;

/**
 * 下载中心复选框
 * @param props 复选框属性
 * @returns 复选框元素
 */
export const DownloaderCheckbox = React.forwardRef<
  HTMLInputElement,
  DownloaderCheckboxProps
>(({ ariaLabel, ...rest }, ref) => {
  return (
    <CheckboxInput
      ref={ref}
      type="checkbox"
      aria-label={ariaLabel}
      {...rest}
    />
  );
});

DownloaderCheckbox.displayName = 'DownloaderCheckbox';
