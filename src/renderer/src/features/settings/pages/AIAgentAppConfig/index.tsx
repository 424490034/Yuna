import React, { useCallback, useEffect, useMemo } from 'react';
import styled from 'styled-components';
import { useDebouncedCallback } from 'use-debounce';
import { ConfigInputCard } from '../../components/ConfigInputCard';
import { Space } from 'antd';
import { ConfigSelectCard } from '../../components/ConfigSelectCard';
import {
  useAIControlEdit,
  useAIControlQuery,
  useAiModels,
  type AIControl,
} from '../../../../apis/ai/control';
import { Form } from '../../../../components/Form';
import { FontSize } from '../../../../styles/FontSize';
import { Color } from '../../../../styles/Color';
import { useMessage } from '../../../../hooks/useMessage';

export const AIAgentAppConfig = () => {
  const [form] = Form.useForm();

  const { error, success } = useMessage();

  const aiUrl = Form.useWatch('aiUrl', form);

  const [{ data: res, loading }, refreshControl] = useAIControlQuery();

  const [{ loading: modelsLoading, data: models }, aiModelsFetch] =
    useAiModels();

  const [, editFetch] = useAIControlEdit();

  const handleAiModelsGet = useDebouncedCallback(
    async (res?: AIControl) => {
      if (res && res.aiUrl && res.apiKey) {
        try {
          aiModelsFetch(`${res?.aiUrl}/v1/models`, res.apiKey);
        } catch (e) {
          error(`获取模型失败: ${e}`);
        }
      }
    },
    1000,
    {
      leading: false,
      trailing: true,
    },
  );

  useEffect(() => {
    form.setFieldsValue(res);
  }, [form, res]);

  useEffect(() => {
    if (aiUrl) {
      handleAiModelsGet(res);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [aiUrl]);

  // info 处理通用 API 地址提交
  const handleUrlSubmit = useCallback(
    async (data?: string) => {
      if (data === res?.aiUrl) {
        return;
      }

      await editFetch({
        data: {
          aiUrl: data,
        },
      });
      success('操作成功');

      refreshControl();
    },
    [editFetch, refreshControl, res?.aiUrl, success],
  );

  // info 处理通用 API 密钥提交
  const handleApiKeySubmit = useCallback(
    async (data?: string) => {
      if (data === res?.apiKey) {
        return;
      }

      await editFetch({
        data: {
          apiKey: data,
        },
      });
      success('操作成功');
      refreshControl();
    },
    [editFetch, refreshControl, res?.apiKey, success],
  );

  // info 处理模型选择提交
  const handleModelSubmit = useCallback(
    async (data?: string) => {
      if (data === res?.modelId) {
        return;
      }

      await editFetch({
        data: {
          modelId: data,
        },
      });
      success('操作成功');
      refreshControl();
    },
    [editFetch, refreshControl, res?.modelId, success],
  );

  const options = useMemo(() => {
    return models?.data
      ?.map((item) => ({
        label: item.id,
        value: item.id,
      }))
      .filter((item) => item.label.startsWith('deepseek-v3.2'));
  }, [models?.data]);

  return (
    <Form form={form} shouldShowFooter={false}>
      <Wrapper size={8} orientation="vertical">
        <Title>乐享AI</Title>
        <Form.Item name="aiUrl" noStyle>
          <ConfigInputCard
            label="模型(OpenAI) API 地址"
            desc="如需使用自定义模型,请输入自定义模型的api地址"
            submitTooltip="提交后,下次对话即生效"
            inputProps={{
              placeholder: '请输入可用的模型api地址',
              allowClear: true,
            }}
            loading={loading}
            onSubmit={handleUrlSubmit}
          />
        </Form.Item>
        <Form.Item name="apiKey" noStyle>
          <ConfigInputCard
            onSubmit={handleApiKeySubmit}
            label="模型(OpenAI) API 密钥"
            desc="如需购买本应用自带模型密钥,请联系管理员"
            submitTooltip="提交后,下次对话即生效"
            inputProps={{
              placeholder: '请输入 api 密钥',
              type: 'password',
              allowClear: true,
            }}
            loading={loading}
          />
        </Form.Item>
        <Form.Item name="modelId" noStyle>
          <ConfigSelectCard
            label="模型使用"
            desc="选择作为底层使用模型(本软件遵循OpenAI规范)"
            submitTooltip="切换后,下次对话即生效"
            onSubmit={handleModelSubmit}
            selectProps={{
              placeholder: '请选择',
              options,
              showSearch: true,
            }}
            loading={loading || modelsLoading}
          />
        </Form.Item>
      </Wrapper>
    </Form>
  );
};

const Wrapper = styled(Space)`
  width: min(96%, 1000px);
  margin: 0 7px !important;
  &.show {
    .tile::after {
      content: ' ' !important;
    }
  }
`;

const Title = styled.div`
  font-size: ${FontSize.Medium};
  color: ${Color.TextPrimary};
`;

