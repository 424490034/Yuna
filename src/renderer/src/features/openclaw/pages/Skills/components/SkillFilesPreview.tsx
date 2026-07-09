import { useCallback, useMemo } from 'react';
import {
  FileTextOutlined,
  FolderOpenOutlined,
  CodeOutlined,
  EyeOutlined,
} from '@ant-design/icons';
import { useSkillOpenReadme } from '../../../apis/skill';
import { message } from 'antd';
import type { Skill } from '../../../types/skill';
import styled from 'styled-components';

/* 技能文件信息 */
interface SkillFile {
  name: string;
  type: 'markdown' | 'code' | 'config' | 'other';
}

/* 从技能推断可能包含的文件 */
function inferSkillFiles(skill: Skill): SkillFile[] {
  const files: SkillFile[] = [];
  files.push({ name: 'SKILL.md', type: 'markdown' });
  files.push({ name: 'skill.json', type: 'config' });
  if (skill.filePath) {
    const fileName =
      skill.filePath.replace(/\\/g, '/').split('/').pop() ?? skill.filePath;
    if (fileName !== 'skill.json' && fileName !== 'SKILL.md') {
      files.push({ name: fileName, type: 'code' });
    }
  }
  return files;
}

/* 文件图标映射 */
const FILE_ICON_MAP: Record<SkillFile['type'], typeof FileTextOutlined> = {
  markdown: FileTextOutlined,
  code: CodeOutlined,
  config: FileTextOutlined,
  other: FileTextOutlined,
};

/* 文件列表容器 */
const FileListContainer = styled.div`
  margin-top: 1rem;
  border-top: 1px solid hsl(var(--border) / 0.3);
  padding-top: 0.75rem;
`;

/* 区域标题 */
const SectionTitle = styled.h4`
  font-size: 0.8125rem;
  font-weight: 500;
  color: hsl(var(--muted-foreground));
  margin: 0 0 0.5rem 0;
`;

/* 文件条目 */
const FileItem = styled.button`
  display: flex;
  align-items: center;
  gap: 0.5rem;
  width: 100%;
  padding: 0.375rem 0.5rem;
  border: none;
  border-radius: 0.375rem;
  background: transparent;
  color: hsl(var(--foreground));
  font-size: 0.8125rem;
  cursor: pointer;
  text-align: left;
  transition:
    background-color var(--duration-fast) var(--ease-out),
    color var(--duration-fast) var(--ease-out);

  &:focus-visible {
    outline: 2px solid hsl(var(--primary) / 0.55);
    outline-offset: 2px;
  }

  &:hover {
    background: hsl(var(--muted) / 0.3);
  }
`;

/* 文件名 */
const FileName = styled.span`
  flex: 1;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
`;

/* 打开文件夹按钮 */
const OpenFolderButton = styled.button`
  display: flex;
  align-items: center;
  gap: 0.375rem;
  padding: 0.375rem 0.625rem;
  border: 1px solid hsl(var(--border) / 0.3);
  border-radius: 0.375rem;
  background: transparent;
  color: hsl(var(--muted-foreground));
  font-size: 0.75rem;
  cursor: pointer;
  margin-top: 0.5rem;
  transition:
    background-color var(--duration-fast) var(--ease-out),
    color var(--duration-fast) var(--ease-out),
    border-color var(--duration-fast) var(--ease-out);

  &:focus-visible {
    outline: 2px solid hsl(var(--primary) / 0.55);
    outline-offset: 2px;
  }

  &:hover {
    background: hsl(var(--muted) / 0.3);
    color: hsl(var(--foreground));
  }
`;

/* SkillFilesPreview 组件属性 */
interface SkillFilesPreviewProps {
  /* 当前技能 */
  skill: Skill;
  /* 打开文件夹回调 */
  onOpenFolder?: (skill: Skill) => Promise<void> | void;
}

/* 技能文件预览组件 */
export function SkillFilesPreview({
  skill,
  onOpenFolder,
}: SkillFilesPreviewProps) {
  /* 消息提示 */
  const [messageApi, contextHolder] = message.useMessage();
  /* 打开文件 hook */
  const [, skillOpenReadmeFetch] = useSkillOpenReadme();

  /* 推断的技能文件列表 */
  const files = useMemo(() => inferSkillFiles(skill), [skill]);

  /* 打开单个文件 */
  const handleOpenFile = useCallback(
    async (file: SkillFile) => {
      try {
        const result = await skillOpenReadmeFetch({
          data: {
            skillId: skill.id,
            slug: skill.slug,
            baseDir: skill.baseDir,
            fileName: file.name,
          },
        });
        if (!result.data?.success) {
          messageApi.error(result.data?.error || `打开文件 ${file.name} 失败`);
        }
      } catch (err) {
        messageApi.error(`打开文件 ${file.name} 失败: ${String(err)}`);
      }
    },
    [skill.id, skill.slug, skill.baseDir, skillOpenReadmeFetch, messageApi],
  );

  /* 打开技能目录 */
  const handleOpenFolder = useCallback(() => {
    onOpenFolder?.(skill);
  }, [onOpenFolder, skill]);

  if (files.length === 0) return null;

  return (
    <FileListContainer>
      {contextHolder}
      <SectionTitle>技能文件</SectionTitle>
      {files.map((file) => {
        const IconComp = FILE_ICON_MAP[file.type];
        return (
          <FileItem
            key={file.name}
            type="button"
            onClick={() => handleOpenFile(file)}
          >
            <IconComp
              aria-hidden="true"
              style={{ fontSize: 14, color: 'hsl(var(--muted-foreground))' }}
            />
            <FileName>{file.name}</FileName>
            <EyeOutlined
              aria-hidden="true"
              style={{ fontSize: 12, color: 'hsl(var(--muted-foreground))' }}
            />
          </FileItem>
        );
      })}
      {skill.baseDir && (
        <OpenFolderButton type="button" onClick={handleOpenFolder}>
          <FolderOpenOutlined aria-hidden="true" style={{ fontSize: 12 }} />
          打开技能目录
        </OpenFolderButton>
      )}
    </FileListContainer>
  );
}
