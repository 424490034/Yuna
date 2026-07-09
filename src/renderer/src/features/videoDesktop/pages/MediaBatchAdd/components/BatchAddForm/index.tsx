import { FormInstance, Input } from 'antd';
import React, { useCallback, useMemo } from 'react';
import {
  BatchAddFormFields,
  BatchAddFormValues,
} from '../../consts/batchAddFormFields';
import styled from 'styled-components';
import { Form } from '../../../../../../components/Form';
import { PaperNameField } from '../../../MediaAdd/MediaForm/PaperNameField';
import { VideoRemark } from '../../../MediaAdd/MediaForm/VideoRemark';
import { VideoTagsField } from '../../../MediaAdd/MediaForm/VideoTagsField';
import { LocalDesktopKeys } from '../../../../consts/videoDesktopType';
import { Switch } from '../../../../../../components/Form/Switch';
import { FolderSelectInput } from '../../../../../../components/Form/FolderSelectInput';
import { WallpaperDataList } from './WallpaperDataList';
import { FontSize } from '../../../../../../styles/FontSize';
import { FontWeight } from '../../../../../../styles/FontWeight';
import { Color } from '../../../../../../styles/Color';
import { useDesktopMenuConfigContext } from '../../../../providers/useMenuConfig';

type BatchAddFormProps = {
  form: FormInstance;
  onSubmit: (data: BatchAddFormValues) => void;
  onScanFolder?: (folderPath: string) => void;
};

export const BatchAddForm = ({
  form,
  onSubmit,
  onScanFolder,
}: BatchAddFormProps) => {
  const { desktopApp } = useDesktopMenuConfigContext();
  const isFullLayout = useMemo(() => desktopApp?.size === 'full', [desktopApp]);

  const createPlaylist = Form.useWatch(
    BatchAddFormFields.CreateWallpaperPlayList,
    form,
  );
  const folderPlaceholder = useMemo(() => '选择包含图片/视频的文件夹', []);
  const handleFolderChange = useCallback(
    (path?: string) => path && onScanFolder?.(path),
    [onScanFolder],
  );
  return (
    <Form form={form} onFinish={onSubmit} shouldShowFooter={false}>
      <Wrapper>
        <LayoutGrid isFull={isFullLayout}>
          <LeftPanel>
            <SectionHeader>
              <NumberBadge>1</NumberBadge>
              <span>壁纸名称</span>
            </SectionHeader>
            <Form.Item
              name={BatchAddFormFields.Name}
              rules={[
                {
                  required: true,
                  message: '请输入',
                },
              ]}
            >
              <PaperNameField />
            </Form.Item>
            <Form.Item
              name={BatchAddFormFields.Type}
              initialValue={LocalDesktopKeys.Local}
              hidden
            >
              <Input />
            </Form.Item>
            <SectionHeader>
              <NumberBadge>2</NumberBadge>
              <span>选择标签</span>
            </SectionHeader>
            <Form.Item
              name={BatchAddFormFields.Tags}
              rules={[
                {
                  validator: (_, value: string[] = []) => {
                    if (value && value.length === 0) {
                      return Promise.reject('请选择标签');
                    }
                    return Promise.resolve();
                  },
                },
              ]}
            >
              <VideoTagsField />
            </Form.Item>
            <SectionHeader>
              <NumberBadge>3</NumberBadge>
              <span>壁纸描述</span>
            </SectionHeader>
            <Form.Item name={BatchAddFormFields.Remark}>
              <VideoRemark />
            </Form.Item>
            <SectionHeader>
              <NumberBadge>4</NumberBadge>
              <span>创建合辑</span>
            </SectionHeader>
            <Form.Item
              name={BatchAddFormFields.CreateWallpaperPlayList}
              valuePropName="checked"
            >
              <Switch />
            </Form.Item>
            {createPlaylist && (
              <>
                <SectionHeader>
                  <NumberBadge>5</NumberBadge>
                  <span>合辑名称</span>
                </SectionHeader>
                <Form.Item
                  name={BatchAddFormFields.WallpaperPlayListName}
                  rules={[{ required: true, message: '请输入合辑名称' }]}
                >
                  <Input placeholder="请输入合辑名称" />
                </Form.Item>
              </>
            )}
          </LeftPanel>
          <RightPanel>
            <SectionHeader>
              <NumberBadge>A</NumberBadge>
              <span>批量文件</span>
            </SectionHeader>
            <FolderSelectWrapper>
              <Form.Item name="scanFolder">
                <FolderSelectInput
                  placeholder={folderPlaceholder}
                  onChange={handleFolderChange}
                />
              </Form.Item>
            </FolderSelectWrapper>
            <WallpaperDataList />
          </RightPanel>
        </LayoutGrid>
      </Wrapper>
    </Form>
  );
};

const Wrapper = styled.div`
  margin-bottom: 50px;
  padding-left: 15px;
  padding-top: 10px;
`;

const FolderSelectWrapper = styled.div`
  width: 500px;
  margin-bottom: 12px;
`;

const LayoutGrid = styled.div<{ isFull: boolean }>`
  display: grid;
  grid-template-columns: ${({ isFull }) => (isFull ? '520px 1fr' : '1fr')};
  grid-gap: 24px;
`;

const LeftPanel = styled.div``;

const RightPanel = styled.div``;

const SectionHeader = styled.div`
  display: flex;
  align-items: center;
  margin: 8px 0 10px 0;
  color: ${Color.TextSecondary};
  font-size: ${FontSize.Medium};
  font-weight: ${FontWeight.Medium};
`;

const NumberBadge = styled.span`
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 20px;
  height: 20px;
  border-radius: 20px;
  background: ${Color.ActionsColor};
  color: ${Color.White};
  font-size: ${FontSize.Small};
  margin-right: 8px;
`;
