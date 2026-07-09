import React, { useMemo } from 'react';
import { FormInstance } from 'antd';
import styled from 'styled-components';
import { Button } from 'antd';
import { Form } from '../../../../../../components/Form';
import { FileSelectInput } from '../../../../../../components/Form';
import { Input } from '../../../../../../components/Form';
import { Select, Options } from '../../../../../../components/Form';
import {
  BatchAddFormFields,
  WallpaperDataValues,
} from '../../consts/batchAddFormFields';
import {
  AnimateTypeOptions,
  AnimateTypeKeys,
} from '../../../../consts/animateType';
import {
  MusicWallpaperTypeKeys,
  MusicWallpaperTypeOptions,
} from '../../../../consts/musicWallpaperType';
import {
  WallpaperTypeKeys,
  WallpaperTypeOptions,
} from '../../../../consts/wallpaperType';
import { VideoDesktopColor } from '../../../../styles/videoDesktopColor';

export const WallpaperDataList = () => {
  const imageAccept = useMemo(() => 'jpg,jpeg,png,gif,webp', []);
  const videoAccept = useMemo(() => 'mp4,flv,mkv,avi', []);
  const audioAccept = useMemo(() => 'mp3,wav,aac,flac', []);
  const wallpaperDataWatch = Form.useWatch(BatchAddFormFields.WallpaperData) as
    | WallpaperDataValues[]
    | undefined;

  return (
    <Form.List name={BatchAddFormFields.WallpaperData}>
      {(fields, { add, remove }) => (
        <>
          <ListHeader>
            <span>批量壁纸文件（{fields.length}）</span>
            <Button
              size="small"
              className="add-btn"
              onClick={() =>
                add({
                  [BatchAddFormFields.WallpaperType]: WallpaperTypeKeys.Image,
                } as WallpaperDataValues)
              }
            >
              添加文件
            </Button>
          </ListHeader>
          <CardsWrapper>
            {fields.map((field) => (
              <CardWrapper key={field.key}>
                <PreviewWrapper>
                  <Form.Item noStyle shouldUpdate>
                    {(formInstance: FormInstance) => {
                      const type: WallpaperTypeKeys | undefined =
                        formInstance?.getFieldValue([
                          BatchAddFormFields.WallpaperData,
                          field.name,
                          BatchAddFormFields.WallpaperType,
                        ]);
                      const filePath: string | undefined =
                        formInstance?.getFieldValue([
                          BatchAddFormFields.WallpaperData,
                          field.name,
                          BatchAddFormFields.WallpaperPath,
                        ]);
                      const previewPath: string | undefined =
                        formInstance?.getFieldValue([
                          BatchAddFormFields.WallpaperData,
                          field.name,
                          BatchAddFormFields.WallpaperPreviewPath,
                        ]);

                      const imgSrc =
                        type === WallpaperTypeKeys.Image
                          ? previewPath || filePath
                          : previewPath;

                      if (!imgSrc && !filePath) {
                        return <EmptyPreview>暂无预览</EmptyPreview>;
                      }

                      if (type === WallpaperTypeKeys.Image) {
                        return <ImgPreview src={imgSrc} alt="预览" />;
                      }

                      return (
                        <VideoPreview
                          src={filePath}
                          poster={imgSrc}
                          muted
                          preload="metadata"
                        />
                      );
                    }}
                  </Form.Item>
                </PreviewWrapper>
                <ContentWrapper>
                  <Row>
                    <Label>地址</Label>
                    <Form.Item shouldUpdate>
                      {(formInst: FormInstance) => {
                        const path: string | undefined =
                          formInst?.getFieldValue([
                            BatchAddFormFields.WallpaperData,
                            field.name,
                            BatchAddFormFields.WallpaperPath,
                          ]);
                        return (
                          <Input
                            readOnly
                            value={path}
                            placeholder="未选择文件"
                            style={{ width: '100%' }}
                          />
                        );
                      }}
                    </Form.Item>
                  </Row>
                  <Row>
                    <Label>类型</Label>
                    <Form.Item
                      name={[field.name, BatchAddFormFields.WallpaperType]}
                      rules={[{ required: true, message: '请选择类型' }]}
                    >
                      <Select style={{ width: 180 }}>
                        {WallpaperTypeOptions.map((opt) => (
                          <Options key={opt.value} value={opt.value}>
                            {opt.label}
                          </Options>
                        ))}
                      </Select>
                    </Form.Item>
                  </Row>
                  <Row>
                    <Label>文件</Label>
                    <Form.Item
                      name={[field.name, BatchAddFormFields.WallpaperPath]}
                      rules={[{ required: true, message: '请选择文件路径' }]}
                    >
                      <FileSelectInput
                        accept={`${imageAccept},${videoAccept}`}
                        placeholder="选择图片或视频文件"
                      />
                    </Form.Item>
                  </Row>
                  <Row>
                    <Label>预览图</Label>
                    <Form.Item
                      name={[
                        field.name,
                        BatchAddFormFields.WallpaperPreviewPath,
                      ]}
                      rules={[{ required: true, message: '请设置预览图片' }]}
                    >
                      <FileSelectInput
                        accept={imageAccept}
                        placeholder="选择预览图"
                      />
                    </Form.Item>
                  </Row>
                  <Form.Item noStyle shouldUpdate>
                    {(formInstance) => {
                      const type: WallpaperTypeKeys | undefined =
                        formInstance?.getFieldValue([
                          BatchAddFormFields.WallpaperData,
                          field.name,
                          BatchAddFormFields.WallpaperType,
                        ]);

                      if (type !== WallpaperTypeKeys.Image) {
                        return null;
                      }

                      return (
                        <>
                          <Row>
                            <Label>动效</Label>
                            <Form.Item
                              name={[
                                field.name,
                                BatchAddFormFields.AnimateType,
                              ]}
                              rules={[
                                { required: true, message: '请选择动效类型' },
                              ]}
                            >
                              <Select style={{ width: 180 }}>
                                {AnimateTypeOptions.map((opt) => (
                                  <Options key={opt.value} value={opt.value}>
                                    {opt.label}
                                  </Options>
                                ))}
                              </Select>
                            </Form.Item>
                          </Row>
                          {wallpaperDataWatch?.[field.name]?.[
                            BatchAddFormFields.AnimateType
                          ] === AnimateTypeKeys.Music && (
                            <Row>
                              <Label>音乐模式</Label>
                              <Form.Item
                                name={[
                                  field.name,
                                  BatchAddFormFields.ImageAudioType,
                                ]}
                                rules={[
                                  { required: true, message: '请选择音乐模式' },
                                ]}
                              >
                                <Select style={{ width: 220 }}>
                                  {MusicWallpaperTypeOptions.map((opt) => (
                                    <Options key={opt.value} value={opt.value}>
                                      {opt.label}
                                    </Options>
                                  ))}
                                </Select>
                              </Form.Item>
                            </Row>
                          )}
                          <Form.Item noStyle shouldUpdate>
                            {(formInst) => {
                              const audioType:
                                | MusicWallpaperTypeKeys
                                | undefined = formInst?.getFieldValue([
                                BatchAddFormFields.WallpaperData,
                                field.name,
                                BatchAddFormFields.ImageAudioType,
                              ]);
                              if (
                                audioType !== MusicWallpaperTypeKeys.AssignMusic
                              ) {
                                return null;
                              }
                              return (
                                <Row>
                                  <Label>音乐文件</Label>
                                  <Form.Item
                                    name={[
                                      field.name,
                                      BatchAddFormFields.ImageAudioPath,
                                    ]}
                                    rules={[
                                      {
                                        required: true,
                                        message: '请选择音乐文件',
                                      },
                                    ]}
                                  >
                                    <FileSelectInput
                                      accept={audioAccept}
                                      placeholder="选择音乐文件"
                                    />
                                  </Form.Item>
                                </Row>
                              );
                            }}
                          </Form.Item>
                        </>
                      );
                    }}
                  </Form.Item>
                </ContentWrapper>
                <ActionWrapper>
                  <Button
                    danger
                    size="small"
                    onClick={() => remove(field.name)}
                  >
                    删除
                  </Button>
                </ActionWrapper>
              </CardWrapper>
            ))}
          </CardsWrapper>
        </>
      )}
    </Form.List>
  );
};

const ListHeader = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  width: 100%;
  margin: 8px 0 12px 0;
  color: ${VideoDesktopColor.TitleColor};

  .add-btn {
    background: #6e7894;
    color: ${VideoDesktopColor.TitleColor};
    border-color: #6e7894;
  }
`;

const CardsWrapper = styled.div`
  display: grid;
  grid-template-columns: 1fr;
  grid-gap: 12px;
`;

const CardWrapper = styled.div`
  display: grid;
  grid-template-columns: 140px 1fr 80px;
  grid-gap: 10px;
  align-items: start;
  padding: 10px;
  border: 1px solid rgba(255, 255, 255, 0.1);
  border-radius: 6px;
`;

const PreviewWrapper = styled.div`
  width: 140px;
  height: 90px;
  background: rgba(0, 0, 0, 0.2);
  border: 1px solid rgba(255, 255, 255, 0.1);
  border-radius: 4px;
  overflow: hidden;

  img,
  video,
  .ant-image,
  .ant-image-img {
    width: 100%;
    height: 100%;
    object-fit: cover;
  }
`;

const ContentWrapper = styled.div`
  display: flex;
  flex-direction: column;
`;

const ActionWrapper = styled.div`
  display: flex;
  align-items: center;
  justify-content: flex-end;
`;

const ImgPreview = styled.img``;

const VideoPreview = styled.video`
  width: 100%;
  height: 100%;
`;

const EmptyPreview = styled.div`
  display: flex;
  align-items: center;
  justify-content: center;
  width: 100%;
  height: 100%;
  font-size: 12px;
  color: ${VideoDesktopColor.TitleColor};
`;

const Row = styled.div`
  display: flex;
  align-items: center;
  margin-bottom: 8px;
`;

const Label = styled.span`
  width: 80px;
  color: ${VideoDesktopColor.TitleColor};
  font-size: 12px;
  margin-bottom: 24px;
`;
