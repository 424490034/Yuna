import React, { useCallback, useEffect, useMemo } from 'react';
import { Button, Flex, message } from 'antd';
import type {
  ImageProviderKey,
  MusicProviderKey,
  VideoProviderKey,
} from '../../../types';
import {
  buildAIMediaModelConfigStorageKey,
  getAIMediaModelConfigDocDefaults,
  isMatchingAIMediaModelConfigValue,
  normalizeModelId,
  supportsAIMediaModelConfig,
} from '../../../consts/modelConfigs';
import { useLatestStorageValue } from '../../../../../../hooks/useLatestStorageValue';
import { Form } from '../../../../../Form';
import { FluxConfigFields } from './FluxConfigFields';
import { KlingConfigFields } from './KlingConfigFields';
import { SeedanceConfigFields } from './SeedanceConfigFields';
import { SoraConfigFields } from './SoraConfigFields';
import { VeoConfigFields } from './VeoConfigFields';
import styled from 'styled-components';
import { Drawer } from '../../../../../Drawer';

type ModelConfigModalProps = {
  open: boolean;
  kind: 'image' | 'video' | 'music';
  provider: ImageProviderKey | VideoProviderKey | MusicProviderKey;
  modelId?: string;
  onCancel: () => void;
  onOk: () => void;
};

type FormValue =
  | string
  | number
  | boolean
  | Record<string, unknown>
  | unknown[];

type FormValues = Record<string, FormValue | undefined>;

export const ModelConfigModal: React.FC<ModelConfigModalProps> = (props) => {
  const { open, kind, provider, modelId, onCancel, onOk } = props;

  const normalizedModelId = useMemo(() => normalizeModelId(modelId), [modelId]);

  const storageKey = useMemo(
    () =>
      buildAIMediaModelConfigStorageKey({
        kind,
        provider,
        modelId: normalizedModelId,
      }),
    [kind, normalizedModelId, provider],
  );

  const [storedValue, setStoredValue] = useLatestStorageValue<unknown>(
    storageKey,
    undefined,
  );

  const defaultConfig = useMemo(() => {
    return getAIMediaModelConfigDocDefaults(kind, provider);
  }, [kind, provider]);

  const savedConfig = useMemo(() => {
    if (!storedValue) return undefined;
    if (
      isMatchingAIMediaModelConfigValue(storedValue, {
        kind,
        provider,
        modelId: normalizedModelId,
      })
    ) {
      return storedValue.config;
    }
    return undefined;
  }, [kind, normalizedModelId, provider, storedValue]);

  const initialConfig = useMemo(() => {
    return savedConfig ?? defaultConfig;
  }, [defaultConfig, savedConfig]);

  const [form] = Form.useForm<FormValues>();

  useEffect(() => {
    if (!open) return;
    if (!initialConfig) {
      form.resetFields();
      return;
    }
    form.setFieldsValue(initialConfig as FormValues);
  }, [form, initialConfig, open]);

  const supported = useMemo(() => {
    return supportsAIMediaModelConfig(kind, provider);
  }, [kind, provider]);

  const renderFields = useMemo(() => {
    if (!supported) return null;
    if (kind === 'image' && provider === 'flux') {
      return <FluxConfigFields disabled={false} />;
    }
    if (kind === 'video' && provider === 'kling') {
      return <KlingConfigFields disabled={false} />;
    }
    if (kind === 'video' && provider === 'veo') {
      return <VeoConfigFields disabled={false} />;
    }
    if (kind === 'video' && provider === 'sora') {
      return <SoraConfigFields disabled={false} />;
    }
    if (kind === 'video' && provider === 'seedance') {
      return <SeedanceConfigFields disabled={false} />;
    }
    return null;
  }, [kind, provider, supported]);

  const normalizePayload = useCallback(
    (values: FormValues) => {
      if (kind === 'video' && provider === 'kling') {
        const cameraControl = values.camera_control;
        if (cameraControl && typeof cameraControl === 'object') {
          const cameraRecord = cameraControl as Record<string, unknown>;
          const typeValue = cameraRecord.type;
          const configValue = cameraRecord.config;
          const hasType = typeof typeValue === 'string' && typeValue.trim();
          const hasConfig =
            configValue && typeof configValue === 'object'
              ? Object.values(configValue as Record<string, unknown>).some(
                  (v) => v !== undefined && v !== null && String(v).length > 0,
                )
              : false;
          if (!hasType && !hasConfig) {
            return { ...values, camera_control: undefined };
          }
        }
      }
      return values;
    },
    [kind, provider],
  );

  const handleFinish = useCallback(
    (values: FormValues) => {
      const nextConfig = normalizePayload(values);
      const payload = {
        version: 1,
        kind,
        provider,
        modelId: normalizedModelId,
        config: nextConfig,
      };
      setStoredValue(payload);
      message.success('已保存模型配置');
      onOk();
    },
    [kind, normalizedModelId, normalizePayload, onOk, provider, setStoredValue],
  );

  const handleSubmit = useCallback(() => {
    form.submit();
  }, [form]);

  const handleInit = useCallback(() => {
    if (!defaultConfig) return;
    setStoredValue(undefined);
    form.setFieldsValue(defaultConfig as FormValues);
    message.success('已初始化为默认配置');
  }, [defaultConfig, form, setStoredValue]);

  const footer = useMemo(() => {
    return (
      <Flex justify="end" gap={8} style={{ width: '100%' }}>
        <Button onClick={onCancel}>取消</Button>
        <Button onClick={handleInit} disabled={!supported}>
          初始化
        </Button>
        <Button type="primary" onClick={handleSubmit} disabled={!supported}>
          确认
        </Button>
      </Flex>
    );
  }, [handleInit, handleSubmit, onCancel, supported]);

  const title = useMemo(() => {
    return `模型配置（${provider} / ${normalizedModelId}）`;
  }, [normalizedModelId, provider]);

  return (
    <Drawer
      size={520}
      open={open}
      title={title}
      onClose={onCancel}
      footer={footer}
      getContainer={() => document.querySelector(`#media-chat`) as HTMLElement}
    >
      <Content>
        {supported ? (
          <Form<FormValues>
            form={form}
            onFinish={handleFinish}
            shouldShowFooter={false}
          >
            {renderFields}
          </Form>
        ) : (
          <div style={{ color: 'rgba(0,0,0,.65)' }}>当前模型暂无可配置项</div>
        )}
      </Content>
    </Drawer>
  );
};

const Content = styled.div`
  width: 100%;
  padding: 24px;
  overflow: auto;
`;
