import React, { useCallback, useState } from 'react';
import styled from 'styled-components';
import { Button, message, Input as AntInput, Select, Switch } from 'antd';
import { camelCase } from 'lodash';
import { Input } from '../../../../../../../../components/Form/Input';
import { RegexInput } from '../../../../../../../../components/Form/RegexInput';
import { Color } from '../../../../../../../../styles/Color';
import { FontSize } from '../../../../../../../../styles/FontSize';
import { FontWeight } from '../../../../../../../../styles/FontWeight';
import {
  ChangeGlobalOptionsRequest,
  useChangeGlobalOptions,
  useGetGlobalOptions,
  useGetVersion,
  useRestartEngine,
} from '../../../../../../../../apis/aria2/config';
import { useLoadConfig } from '../../../../../../../../apis/aria2/app';

export interface ConfigItemProps {
  label: string;
  name: string;
  type: 'text' | 'password' | 'number' | 'select' | 'switch' | 'regex';
  placeholder?: string;
  options?: Array<{ value: string; label: string }>;
  regex?: RegExp;
  value?: string | number | boolean;
  validate?: (value: string | number | boolean) => string | undefined;
  onSave?: (name: string, value: string | number | boolean) => Promise<void>;
}

export const ConfigItem: React.FC<ConfigItemProps> = ({
  label,
  name,
  type,
  placeholder,
  options,
  regex,
  value: initialValue,
  validate,
  onSave,
}) => {
  const [value, setValue] = useState<string | number | boolean>(
    initialValue ?? '',
  );
  const [saving, setSaving] = useState(false);

  // API hooks
  const [, changeGlobalOptions] = useChangeGlobalOptions(
    {} as ChangeGlobalOptionsRequest,
  );
  const [, restartEngine] = useRestartEngine({});
  const [, getGlobalOptions] = useGetGlobalOptions(true);
  const [, getVersion] = useGetVersion(true);
  const [, refetchConfig] = useLoadConfig(true);

  const wait = useCallback((ms: number) => {
    return new Promise<void>((resolve) => {
      setTimeout(resolve, ms);
    });
  }, []);

  const checkEngineHealthy = useCallback(async () => {
    const maxAttempts = 6;
    for (let i = 0; i < maxAttempts; i += 1) {
      try {
        const resp = await getVersion();
        const data = resp.data as unknown;
        if (data && typeof data === 'object') {
          return true;
        }
      } finally {
        await wait(500);
      }
    }
    return false;
  }, [getVersion, wait]);

  const handleSave = useCallback(async () => {
    const validateMessage = validate?.(value);
    if (validateMessage) {
      message.error(validateMessage);
      return;
    }

    try {
      setSaving(true);

      if (onSave) {
        await onSave(name, value);
      } else {
        const previousResp = await getGlobalOptions();
        const previousOptions = previousResp.data as unknown as Record<
          string,
          unknown
        >;
        const previousKey = camelCase(name);
        const previousValue =
          previousOptions[previousKey] ?? previousOptions[name];

        const nextOptions: Record<string, string> = {
          [name]: String(value),
        };

        await changeGlobalOptions({ data: { options: nextOptions } });
        await restartEngine();

        const ok = await checkEngineHealthy();
        if (ok) {
          message.success('配置保存成功');
          message.success('Aria2引擎重启成功');
          refetchConfig();
          return;
        }

        const rollbackOptions: Record<string, string> = {
          [name]:
            previousValue === undefined || previousValue === null
              ? ''
              : String(previousValue),
        };

        await changeGlobalOptions({ data: { options: rollbackOptions } });
        await restartEngine();
        const rollbackOk = await checkEngineHealthy();

        if (rollbackOk) {
          message.error('配置保存后引擎异常，已回退并重启');
          refetchConfig();
        } else {
          message.error('配置保存后引擎异常，回退失败，请检查配置');
        }
      }
    } catch (_error) {
      message.error('保存配置失败');
    } finally {
      setSaving(false);
    }
  }, [
    validate,
    value,
    onSave,
    name,
    getGlobalOptions,
    changeGlobalOptions,
    restartEngine,
    checkEngineHealthy,
    refetchConfig,
  ]);

  const renderInput = useCallback(() => {
    switch (type) {
      case 'text':
        return (
          <Input
            value={String(value)}
            onChange={(e) => setValue(e.target.value)}
            placeholder={placeholder}
          />
        );
      case 'password':
        return (
          <AntInput.Password
            value={String(value)}
            onChange={(e) => setValue(e.target.value)}
            placeholder={placeholder}
          />
        );
      case 'number':
        return (
          <Input
            type="number"
            value={String(value)}
            onChange={(e) => setValue(Number(e.target.value))}
            placeholder={placeholder}
          />
        );
      case 'regex':
        return (
          <RegexInput
            regex={regex!}
            value={String(value)}
            onChange={(val) => setValue(val)}
            placeholder={placeholder}
            style={{ width: '100%' }}
          />
        );
      case 'select':
        return (
          <Select
            value={String(value)}
            onChange={(val) => setValue(val)}
            style={{ width: '100%' }}
            options={options}
          />
        );
      case 'switch':
        return (
          <Switch
            checked={Boolean(value)}
            onChange={(checked) => setValue(checked)}
          />
        );
      default:
        return null;
    }
  }, [type, value, placeholder, regex, options]);

  return (
    <ConfigItemWrapper>
      <LabelWrapper>
        <Label>{label}</Label>
      </LabelWrapper>
      <InputWrapper>
        {renderInput()}
        <SaveButton type="primary" loading={saving} onClick={handleSave}>
          保存
        </SaveButton>
      </InputWrapper>
    </ConfigItemWrapper>
  );
};

const ConfigItemWrapper = styled.div`
  display: flex;
  align-items: center;
  flex-direction: column;
  margin-bottom: 16px;
  gap: 16px;
`;

const LabelWrapper = styled.div`
  flex-shrink: 0;
  width: 100%;
`;

const Label = styled.label`
  color: ${Color.TextPrimary};
  font-size: ${FontSize.Medium};
  font-weight: ${FontWeight.Medium};
  line-height: 1.5;
`;

const InputWrapper = styled.div`
  display: flex;
  gap: 8px;
  flex: 1;
  width: 100%;
`;

const SaveButton = styled(Button)``;
