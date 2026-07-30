// info FileSupportTags — 按附件类型自动生成智能操作标签
// info 点击标签将对应提示文本插入输入框
// info 从旧 AIChat/components/InputArea/FileSupportTags.tsx 迁移到 shared Inputbar

import React, { useMemo, useCallback } from 'react';
import type { GetProp } from 'antd';
import { Attachments } from '@ant-design/x';
import { Button, Flex, Tag, Tooltip, Typography } from 'antd';
import { DeleteOutlined } from '@ant-design/icons';
import {
  buildSupportGroups,
  classifyFileKind,
  extractExt,
  type AttachmentInfo,
} from './utils/fileSupport';

type AttachmentsFileItem = GetProp<typeof Attachments, 'items'>[number];

export interface FileSupportTagsProps {
  // info 附件文件列表（antdx Attachments 管理的 UploadFile 格式）
  files: AttachmentsFileItem[];
  // info 点击标签时将文本插入输入框
  onInsertText: (text: string) => void;
  // info 删除单个附件
  onRemoveFile: (uid: string) => void;
}

export const FileSupportTags: React.FC<FileSupportTagsProps> = ({
  files,
  onInsertText,
  onRemoveFile,
}) => {
  const attachmentInfos = useMemo<AttachmentInfo[]>(() => {
    return files.map((file) => {
      const uid = String(file.uid);
      const name = typeof file.name === 'string' ? file.name : `附件-${uid}`;
      const ext = extractExt(name);
      const kind = classifyFileKind(ext);
      return { uid, name, ext, kind };
    });
  }, [files]);

  const supportGroups = useMemo(
    () => buildSupportGroups(attachmentInfos),
    [attachmentInfos],
  );

  const handleInsert = useCallback(
    (buildText: () => string) => {
      onInsertText(buildText());
    },
    [onInsertText],
  );

  if (!supportGroups.length) return null;

  return (
    <div style={{ maxHeight: 250, overflowY: 'auto', userSelect: 'none' }}>
      <Flex vertical gap={8}>
        {supportGroups.map((group) => {
          const uid = group.key.startsWith('file-')
            ? group.key.slice('file-'.length)
            : '';

          return (
            <Flex
              key={group.key}
              gap={12}
              align="center"
              style={{
                width: '100%',
                padding: '10px 12px',
                borderRadius: 10,
                border: '0.5px solid var(--border-color)',
                background: 'var(--background-secondary)',
              }}
            >
              <Typography.Text
                ellipsis
                style={{ width: 220, flex: '0 0 220px', maxWidth: 220 }}
                title={group.title}
              >
                {group.title}
              </Typography.Text>

              <Tooltip
                placement="topLeft"
                title="本软件支持以下功能，点击即可快速插入范本，您也可以自行说明用处"
              >
                <Flex
                  gap={8}
                  wrap="nowrap"
                  style={{ flex: 1, minWidth: 0, overflowX: 'auto' }}
                >
                  {group.tags.map((tag) => (
                    <Tag
                      key={`${group.key}-${tag.key}`}
                      color="blue"
                      style={{ cursor: 'pointer', flex: '0 0 auto' }}
                      onClick={(e) => {
                        e.stopPropagation();
                        e.preventDefault();
                        handleInsert(tag.buildText);
                      }}
                    >
                      {tag.label}
                    </Tag>
                  ))}
                </Flex>
              </Tooltip>

              {uid ? (
                <Button
                  type="text"
                  icon={<DeleteOutlined />}
                  onClick={(e) => {
                    e.stopPropagation();
                    e.preventDefault();
                    onRemoveFile(uid);
                  }}
                  danger
                />
              ) : (
                <div style={{ width: 32, flex: '0 0 32px' }} />
              )}
            </Flex>
          );
        })}
      </Flex>
    </div>
  );
};
