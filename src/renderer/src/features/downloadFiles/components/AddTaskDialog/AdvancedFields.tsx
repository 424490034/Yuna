import React from 'react';
import { Form, Input, InputNumber } from 'antd';
import styled from 'styled-components';
import { DownloaderTheme } from '../../styles/tokens';

/** 高级字段容器 */
const Advanced = styled.div`
  display: grid;
  grid-template-columns: 88px minmax(0, 1fr);
  align-items: center;
  gap: 8px 12px;
  padding: 10px;
  border-radius: 8px;
  background: color-mix(in srgb, var(--dl-muted) 45%, transparent);
`;

/** 字段标签 */
const Label = styled.span`
  font-size: ${DownloaderTheme.fontSize.small};
  color: var(--dl-muted-foreground);
`;

/** 高级字段属性 */
export interface AdvancedFieldsProps {
  /** 是否种子模式 */
  torrentMode: boolean;
}

/**
 * 新建任务高级字段
 * @param props 高级字段属性
 * @returns 高级字段元素
 */
export const AdvancedFields: React.FC<AdvancedFieldsProps> = ({
  torrentMode,
}: AdvancedFieldsProps) => {
  return (
    <Advanced>
      {torrentMode ? (
        <>
          <Label>下载限速</Label>
          <Form.Item name="maxDownloadLimit" noStyle>
            <InputNumber min={0} placeholder="字节/秒，0 表示不限速" />
          </Form.Item>
          <Label>上传限速</Label>
          <Form.Item name="maxUploadLimit" noStyle>
            <InputNumber min={0} placeholder="字节/秒，0 表示不限速" />
          </Form.Item>
          <Label>分享率</Label>
          <Form.Item name="seedRatio" noStyle>
            <InputNumber min={0} step={0.1} />
          </Form.Item>
        </>
      ) : (
        <>
          <Label>文件名</Label>
          <Form.Item name="filename" noStyle>
            <Input placeholder="自动" />
          </Form.Item>
          <Label>连接数</Label>
          <Form.Item name="split" noStyle>
            <InputNumber min={1} max={128} />
          </Form.Item>
          <Label>User-Agent</Label>
          <Form.Item name="userAgent" noStyle>
            <Input.TextArea
              rows={2}
              placeholder="留空使用全局 User-Agent"
            />
          </Form.Item>
          <Label>Referer</Label>
          <Form.Item name="referer" noStyle>
            <Input placeholder="https://example.com" />
          </Form.Item>
          <Label>代理</Label>
          <Form.Item name="allProxy" noStyle>
            <Input placeholder="[http://][USER:PASSWORD@]HOST[:PORT]" />
          </Form.Item>
          <Label>Cookie</Label>
          <Form.Item name="cookie" noStyle>
            <Input placeholder="name=value; name2=value2" />
          </Form.Item>
          <Label>Authorization</Label>
          <Form.Item name="authorization" noStyle>
            <Input placeholder="Bearer … 或 Basic …" />
          </Form.Item>
          <Label>自定义 Header</Label>
          <Form.Item name="headers" noStyle>
            <Input.TextArea
              rows={3}
              placeholder="每行一个，例如：X-Token: value"
            />
          </Form.Item>
        </>
      )}
      <Label>附加链接</Label>
      <Form.Item name="extraUris" noStyle>
        <Input.TextArea rows={2} placeholder="每行一个附加链接" />
      </Form.Item>
    </Advanced>
  );
};
