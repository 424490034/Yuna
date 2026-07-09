import { InputProps } from 'antd';
import React, { ChangeEvent, useCallback } from 'react';
import { Input } from '../Input';

export interface RegexInputProps
  extends Omit<InputProps, 'value' | 'onChange'> {
  regex?: RegExp | RegExp[];
  value?: string;
  onChange?: (value: string) => void;
  dataTestId?: string;
  onCustomChange?: (value: string) => void;
}

export const RegexInput = ({
  regex,
  onChange,
  value: globalValue,
  dataTestId,
  onCustomChange,
  ...rest
}: RegexInputProps) => {
  const onRegexChange = useCallback(
    (value: string) => {
      if (!value) {
        onChange?.(value);
        onCustomChange?.(value);
        return;
      }
      if (Array.isArray(regex)) {
        if (regex.every((item) => item.test(value))) {
          onChange?.(value);
          onCustomChange?.(value);
        }
        return;
      }

      if (regex?.test(value)) {
        onChange?.(value);
        onCustomChange?.(value);
      }
    },
    [onChange, regex, onCustomChange]
  );

  const handleChange = useCallback(
    ({ target: { value } }: ChangeEvent<HTMLInputElement>) => {
      if (!regex) {
        onChange?.(value);
        onCustomChange?.(value);
        return;
      }
      onRegexChange(value);
    },
    [regex, onChange, onCustomChange, onRegexChange]
  );

  return (
    <Input
      {...rest}
      value={globalValue ?? ''}
      onChange={handleChange}
      data-testid={dataTestId ?? 'form-regex-input'}
    />
  );
};
