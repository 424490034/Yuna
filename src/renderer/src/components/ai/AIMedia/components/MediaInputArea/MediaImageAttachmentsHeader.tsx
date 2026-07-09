import React, { useCallback, useMemo } from 'react';
import { Attachments, Sender } from '@ant-design/x';
import { Button, Empty, Flex, GetProp, Image, message } from 'antd';
import { CloudUploadOutlined, DeleteOutlined } from '@ant-design/icons';
import { openSeleteFile } from '../../../../../utils/ipcRenderer';
import { useAIMediaImageAttachmentsContext } from '../../providers/imageAttachments';
import { filePathToFileUrl } from '../../utils/fileUrl';
import styled from 'styled-components';

type AttachmentItems = GetProp<typeof Attachments, 'items'>;
type AttachmentChange = GetProp<typeof Attachments, 'onChange'>;

const IMAGE_EXTS = [
  'png',
  'jpg',
  'jpeg',
  'webp',
  'gif',
  'bmp',
  'avif',
  'ico',
  'jfif',
  'pjpeg',
  'pjp',
] as const;

const isImageFile = (file: AttachmentItems[number]) => {
  const name = typeof file.name === 'string' ? file.name : '';
  const ext = name.split('.').pop()?.toLowerCase() ?? '';
  if (IMAGE_EXTS.includes(ext as (typeof IMAGE_EXTS)[number])) return true;
  return Boolean(file.type?.toLowerCase().startsWith('image/'));
};

export type MediaImageAttachmentsHeaderProps = {
  disabled: boolean;
  maxCount: number;
};

export const MediaImageAttachmentsHeader: React.FC<
  MediaImageAttachmentsHeaderProps
> = ({ disabled, maxCount }) => {
  const {
    attachmentsOpen,
    setAttachmentsOpen,
    attachedFiles,
    setAttachedFiles,
    filePathMap,
    setFilePathMap,
    removeImageAttachment,
  } = useAIMediaImageAttachmentsContext();

  const handleAttachmentsOpenChange = useCallback(
    (open: boolean) => setAttachmentsOpen(open),
    [setAttachmentsOpen],
  );

  const handleAttachmentsChange: AttachmentChange = useCallback(
    async (info) => {
      const nextFileList = info.fileList.filter(isImageFile).slice(0, maxCount);
      if (info.fileList.length !== nextFileList.length) {
        message.warning(`仅支持上传图片，最多 ${maxCount} 张`);
      }

      const nextMap: Record<string, string> = {};

      for (const file of nextFileList) {
        const uid = String(file.uid);
        const prevPath = filePathMap[uid];
        if (prevPath) {
          nextMap[uid] = prevPath;
          continue;
        }

        let filePath = '';
        const originFile = file.originFileObj as File | undefined;

        if (originFile && window.electron?.utils?.onQueryFilePath) {
          filePath = window.electron.utils.onQueryFilePath(originFile) || '';
        }

        if (!filePath) {
          filePath = await openSeleteFile('', {
            filters: [{ name: 'Images', extensions: [...IMAGE_EXTS] }],
          });
        }

        if (filePath) {
          nextMap[uid] = filePath;
        }
      }

      setFilePathMap(nextMap);
      setAttachedFiles(nextFileList);
    },
    [filePathMap, maxCount, setAttachedFiles, setFilePathMap],
  );

  const previews = useMemo(() => {
    return attachedFiles
      .map((file) => {
        const uid = String(file.uid);
        const path = filePathMap[uid];
        if (!path) return undefined;
        return {
          uid,
          path,
          url: filePathToFileUrl(path),
        };
      })
      .filter((v): v is { uid: string; path: string; url: string } =>
        Boolean(v),
      );
  }, [attachedFiles, filePathMap]);

  return (
    <Sender.Header
      title="图片附件"
      open={attachmentsOpen}
      onOpenChange={handleAttachmentsOpenChange}
      styles={{ content: { padding: 0, position: 'relative' } }}
    >
      <Attachments
        beforeUpload={() => false}
        multiple
        accept="image/*"
        items={attachedFiles}
        onChange={handleAttachmentsChange}
        disabled={disabled}
        placeholder={(type) =>
          type === 'drop'
            ? { title: '将图片拖拽至此' }
            : {
                icon: <CloudUploadOutlined />,
                title: '上传图片',
                description: '点击或拖拽图片到此区域',
              }
        }
      >
        <div style={{ width: '100%' }}>
          {previews.length > 0 ? (
            <div style={{ padding: 12 }}>
              <Flex gap={12} align="stretch" style={{ width: '100%' }}>
                <Flex gap={12} wrap="wrap" style={{ flex: 1, minWidth: 0 }}>
                  {previews.map((p) => (
                    <div
                      key={p.uid}
                      style={{
                        width: 112,
                        borderRadius: 10,
                        border: '1px solid rgba(0, 0, 0, 0.08)',
                        padding: 8,
                        background: '#fff',
                      }}
                    >
                      <Image
                        src={p.url}
                        width={96}
                        height={96}
                        style={{ objectFit: 'cover', borderRadius: 8 }}
                        preview={false}
                      />
                      <Flex justify="space-between" align="center">
                        <span
                          style={{ fontSize: 12, color: 'rgba(0,0,0,.65)' }}
                        >
                          {p.path.split(/[/\\]/).pop()}
                        </span>
                        <Button
                          type="text"
                          icon={<DeleteOutlined />}
                          onClick={(e) => {
                            e.stopPropagation();
                            e.preventDefault();
                            removeImageAttachment(p.uid);
                          }}
                          disabled={disabled}
                          danger
                        />
                      </Flex>
                    </div>
                  ))}
                </Flex>
                <div
                  style={{
                    flex: '0 0 104px',
                    display: 'flex',
                    flexDirection: 'column',
                  }}
                >
                  <Button type="dashed" style={{ width: '100%', flex: 1 }}>
                    继续上传
                  </Button>
                </div>
              </Flex>
            </div>
          ) : (
            <div style={{ minHeight: 100 }}>
              <EmptyWrapper>
                <Empty
                  image={Empty.PRESENTED_IMAGE_SIMPLE}
                  description="请选择图片"
                />
              </EmptyWrapper>
            </div>
          )}
        </div>
      </Attachments>
    </Sender.Header>
  );
};

const EmptyWrapper = styled.div`
  flex: 1;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 24px;
  position: absolute;
  left: 0;
  right: 0;
  bottom: 0;
  top: 0;
`;
