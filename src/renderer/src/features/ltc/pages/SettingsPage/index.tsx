import React, { useCallback, useEffect, useMemo, useState } from 'react';
import styled from 'styled-components';
import { Form, Select } from '../../../../components/Form';
import { FolderSelectInput } from '../../../../components/Form/FolderSelectInput';
import { Color } from '../../../../styles/Color';
import { FontSize } from '../../../../styles/FontSize';
import { FontWeight } from '../../../../styles/FontWeight';
import { useMessage } from '../../../../hooks/useMessage';
import { useLTCConfigQuery, useLTCConfigEdit } from '../../../../apis/ltc';
import type {
  LTCFormat,
  LTCMergeMode,
  LTCPlatform,
} from '../../../../apis/ltc';
import { Switch } from '../../../../components/Form/Switch';
import { NavigateLite } from './components/NavigateLite';
import BgcImage from '../../../../assets/project/project-bgc.png';
import { Setting } from '@icon-park/react';
import { IIconProps } from '@icon-park/react/lib/runtime';

interface DefaultLTCFormValues {
  outputFile: string;
  downloadOnly: boolean;
  format: LTCFormat;
  mergeMode: LTCMergeMode;
  platform: LTCPlatform;
}

export enum LTCSettingsTabKeys {
  DefaultConfig = 'DEFAULT_CONFIG',
}

export const LTCSettingsTabDict: Record<LTCSettingsTabKeys, string> = {
  [LTCSettingsTabKeys.DefaultConfig]: '默认配置 (Default Config)',
};

export const LTCSettingsTabOptions: Array<{
  label: string;
  value: LTCSettingsTabKeys;
  Comp: React.FunctionComponent<IIconProps>;
}> = [
  {
    label: LTCSettingsTabDict[LTCSettingsTabKeys.DefaultConfig],
    value: LTCSettingsTabKeys.DefaultConfig,
    Comp: Setting,
  },
];

export const SettingsPage: React.FC = () => {
  const { success, error } = useMessage();
  const [form] = Form.useForm<DefaultLTCFormValues>();

  const [{ loading: queryLoading }, queryFetch] = useLTCConfigQuery();
  const [{ loading: editLoading }, editFetch] = useLTCConfigEdit();

  const [configTabKey, setConfigTabKey] = useState<LTCSettingsTabKeys>(
    LTCSettingsTabKeys.DefaultConfig,
  );

  const updateConfigTabKey = useCallback((tabKey: LTCSettingsTabKeys) => {
    setConfigTabKey(tabKey);
  }, []);

  const initFetchConfig = useCallback(async () => {
    const { data } = await queryFetch();

    const initData = {
      outputFile: data?.outputFile ?? '',
      downloadOnly: data?.downloadOnly ?? false,
      format: (data?.format ?? 'ass') as LTCFormat,
      mergeMode: (data?.mergeMode ?? 1) as LTCMergeMode,
    };

    form.setFieldsValue(initData);
  }, [form, queryFetch]);

  useEffect(() => {
    // 初始化时查询当前默认配置
    initFetchConfig();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleSubmit = useCallback(async () => {
    try {
      const values = await form.validateFields();
      await editFetch({ data: values });
      success('默认配置保存成功');
    } catch (_e) {
      error('保存失败，请检查表单数据');
    }
  }, [form, editFetch, success, error]);

  const formatOptions = useMemo(
    () => [
      { value: 'ass' as LTCFormat, label: 'ASS字幕格式' },
      { value: 'srt' as LTCFormat, label: 'SRT字幕格式' },
    ],
    [],
  );

  const mergeModeOptions = useMemo(
    () => [
      { value: 1 as LTCMergeMode, label: '模式1 - 原文和译文分行显示' },
      { value: 2 as LTCMergeMode, label: '模式2 - 原文和译文同行显示' },
      { value: 3 as LTCMergeMode, label: '模式3 - 仅显示原文' },
    ],
    [],
  );

  return (
    <Wrapper>
      <NavigateLite<LTCSettingsTabKeys>
        tabKey={configTabKey}
        tabs={LTCSettingsTabOptions}
        onUpdateTabKey={updateConfigTabKey}
      />
      <ContentWrapper>
        <BackImage src={BgcImage} />
        <BodyWrapper>
          {configTabKey === LTCSettingsTabKeys.DefaultConfig && (
            <ContentBody>
              <Header>歌词转换工具 - 全局默认配置</Header>
              <Form
                form={form}
                layout="vertical"
                onFinish={handleSubmit}
                style={{ width: '100%', maxWidth: 720 }}
                submitProps={{ loading: editLoading || queryLoading }}
                cancelProps={{ loading: editLoading || queryLoading }}
              >
                <Form.Item
                  label="输出文件路径"
                  name="outputFile"
                  rules={[{ required: true, message: '请选择输出文件路径' }]}
                >
                  <FolderSelectInput placeholder="选择保存位置" />
                </Form.Item>

                <Form.Item label="输出格式" name="format">
                  <Select options={formatOptions} />
                </Form.Item>

                <Form.Item label="合并模式" name="mergeMode">
                  <Select options={mergeModeOptions} />
                </Form.Item>

                <Form.Item
                  label="仅下载歌词"
                  name="downloadOnly"
                  valuePropName="checked"
                >
                  <Switch />
                </Form.Item>
              </Form>
            </ContentBody>
          )}
        </BodyWrapper>
      </ContentWrapper>
    </Wrapper>
  );
};

const Header = styled.h2`
  color: ${Color.TextPrimary};
  font-size: ${FontSize.Large};
  font-weight: ${FontWeight.Medium};
  margin: 16px 0 24px;
`;

const Wrapper = styled.div`
  width: 100%;
  height: 100%;
  background-color: ${Color.BackgroundSecondary};
  display: flex;
  overflow: hidden;
`;

const ContentWrapper = styled.div`
  flex: 1;
  display: flex;
  flex-direction: column;
  position: relative;
`;

const BodyWrapper = styled.div`
  flex: 1;
  display: flex;
  overflow: auto;
  position: relative;
  z-index: 5;
`;

const BackImage = styled.img`
  position: absolute;
  top: 0;
  right: 0;
  bottom: 0;
  left: 0;
  z-index: 4;
  width: 100%;
  height: 100%;
`;

const ContentBody = styled.div`
  flex: 1;
  padding: 24px;
  display: flex;
  flex-direction: column;
  align-items: center;
  background: ${Color.BackgroundPrimary};
`;
