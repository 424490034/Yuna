import { t } from '../../i18n';
import React from 'react';
import { Form, Input, InputNumber } from 'antd';
import styled from 'styled-components';
import { DownloaderTheme } from '../../styles/tokens';
import { StructuredLineEditor } from './StructuredLineEditor';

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

/** 跨列字段标签 */
const WideLabel = styled(Label)`
  grid-column: 1 / -1;
`;

/** 跨列字段容器 */
const WideField = styled.div`
  grid-column: 1 / -1;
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
          <Label>{t("Download limit")}</Label>
          <Form.Item name="maxDownloadLimit" noStyle>
            <InputNumber min={0} placeholder={t("bytes/s; 0 means unlimited")} />
          </Form.Item>
          <Label>{t("Upload limit")}</Label>
          <Form.Item name="maxUploadLimit" noStyle>
            <InputNumber min={0} placeholder={t("bytes/s; 0 means unlimited")} />
          </Form.Item>
          <Label>{t("Share ratio")}</Label>
          <Form.Item name="seedRatio" noStyle>
            <InputNumber min={0} max={100} step={0.1} />
          </Form.Item>
          <Label>{t("Seed time (minutes)")}</Label>
          <Form.Item name="seedTime" noStyle>
            <InputNumber min={0} max={525600} precision={0} />
          </Form.Item>
        </>
      ) : (
        <>
          <Label>{t("File name")}</Label>
          <Form.Item name="filename" noStyle>
            <Input placeholder={t("Auto")} />
          </Form.Item>
          <Label>{t("Connections")}</Label>
          <Form.Item name="split" noStyle>
            <InputNumber min={1} max={128} />
          </Form.Item>
          <Label>{t("User-Agent")}</Label>
          <Form.Item name="userAgent" noStyle>
            <Input.TextArea
              rows={2}
              placeholder={t("Leave empty to use the global User-Agent")}
            />
          </Form.Item>
          <Label>{t("Referer")}</Label>
          <Form.Item name="referer" noStyle>
            <Input placeholder={t("https://example.com")} />
          </Form.Item>
          <Label>{t("Proxy")}</Label>
          <Form.Item name="allProxy" noStyle>
            <Input
              placeholder={t(
                "Proxy format: [http://][USER:PASSWORD@]HOST[:PORT]",
              )}
            />
          </Form.Item>
          <Label>{t("Cookie")}</Label>
          <Form.Item name="cookie" noStyle>
            <Input placeholder={t("name=value; name2=value2")} />
          </Form.Item>
          <Label>{t("Authorization")}</Label>
          <Form.Item name="authorization" noStyle>
            <Input placeholder={t("Bearer ... or Basic ...")} />
          </Form.Item>
          <WideLabel>{t("Custom header")}</WideLabel>
          <WideField>
            <Form.Item name="headers" noStyle>
              <StructuredLineEditor
                mode="headers"
                ariaLabel={t("Custom header")}
                addLabel={t("Add header")}
                emptyHint={t("Add headers to send with this task")}
                placeholder={t("e.g. X-Token: value")}
              />
            </Form.Item>
          </WideField>
        </>
      )}
      <WideLabel>{t("Additional links")}</WideLabel>
      <WideField>
        <Form.Item name="extraUris" noStyle>
          <StructuredLineEditor
            mode="urls"
            ariaLabel={t("Additional links")}
            addLabel={t("Add link")}
            emptyHint={t("Add extra links to download with this task")}
            placeholder={t("https://example.com/file.zip")}
          />
        </Form.Item>
      </WideField>
    </Advanced>
  );
};
