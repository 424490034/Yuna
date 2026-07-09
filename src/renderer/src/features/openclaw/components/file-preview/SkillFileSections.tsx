/**
 * 技能文件分组展示
 * 按路径模式将技能文件归类到不同卡片分组
 */
import { useMemo } from 'react';
import { FolderOutlined } from '@ant-design/icons';
import styled from 'styled-components';
import { Color } from '../../../../styles/Color';
import { FontSize } from '../../../../styles/FontSize';
import { FontWeight } from '../../../../styles/FontWeight';

/* 技能文件条目 */
export interface SkillFileEntry {
  fileName: string;
  filePath: string;
  ext: string;
}

/* 技能文件分组 */
export interface SkillFileSection {
  label: string;
  files: SkillFileEntry[];
}

/* 分组容器 */
const SectionsContainer = styled.div`
  display: flex;
  flex-direction: column;
  gap: 16px;
`;

/* 单个分组卡片 */
const SectionCard = styled.div`
  border-radius: 8px;
  border: 1px solid ${Color.BorderPrimary};
  background: ${Color.BackgroundSecondary};
  overflow: hidden;
`;

/* 分组标题 */
const SectionHeader = styled.div`
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 10px 14px;
  font-size: ${FontSize.Small};
  font-weight: ${FontWeight.Medium};
  color: ${Color.TextColor};
  border-bottom: 1px solid ${Color.BorderColorTwo};
  background: ${Color.BackgroundPrimary};
`;

/* 文件列表 */
const FileList = styled.div`
  display: flex;
  flex-direction: column;
`;

/* 文件条目行 */
const FileRow = styled.div`
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 8px 14px;
  font-size: ${FontSize.Small};
  color: ${Color.TextPrimary};
  border-bottom: 1px solid ${Color.BorderColorTwo};

  &:last-child {
    border-bottom: none;
  }
`;

/* 文件图标 */
const FileIcon = styled.span`
  display: flex;
  align-items: center;
  color: ${Color.TextSecondary};
  font-size: ${FontSize.XSmall};
  background: ${Color.BackgroundSecondary};
  padding: 2px 6px;
  border-radius: 3px;
  font-family: 'Consolas', monospace;
`;

/* SkillFileSections 属性 */
interface SkillFileSectionsProps {
  /* 技能文件列表 */
  files: SkillFileEntry[];
}

/* 文件分类路径模式 */
const CATEGORY_RULES: Array<{
  label: string;
  pattern: RegExp;
}> = [
  { label: '文档', pattern: /(?:\.md|\.markdown|README|\.adoc)$/i },
  { label: '脚本', pattern: /(?:\.sh|\.py|\.js)$/i },
  { label: 'Hooks', pattern: /(?:hooks?\/)/i },
  { label: '资源', pattern: /(?:\.(?:png|jpg|jpeg|gif|svg|ico|webp|ttf|woff2?|eot|mp3|wav|ogg)$|assets?\/(?:images|fonts|sounds)\/)/i },
];

/* 默认分类名称 */
const DEFAULT_CATEGORY = '其他';

/* 根据文件信息判断所属分类 */
function classifyFile(file: SkillFileEntry): string {
  const fullPath = `${file.filePath}/${file.fileName}`.replace(/\\/g, '/');
  for (const rule of CATEGORY_RULES) {
    if (rule.pattern.test(fullPath)) return rule.label;
  }
  return DEFAULT_CATEGORY;
}

/* 技能文件分组组件 */
export function SkillFileSections({ files }: SkillFileSectionsProps) {
  /* 按分类分组文件 */
  const sections = useMemo(() => {
    const grouped = new Map<string, SkillFileEntry[]>();

    for (const file of files) {
      const category = classifyFile(file);
      const existing = grouped.get(category);
      if (existing) {
        existing.push(file);
      } else {
        grouped.set(category, [file]);
      }
    }

    const result: SkillFileSection[] = [];
    /* 按预定义顺序输出分类 */
    const orderedLabels = CATEGORY_RULES.map((r) => r.label).concat(DEFAULT_CATEGORY);
    for (const label of orderedLabels) {
      const categoryFiles = grouped.get(label);
      if (categoryFiles && categoryFiles.length > 0) {
        result.push({ label, files: categoryFiles });
      }
    }
    return result;
  }, [files]);

  /* 空状态 */
  if (sections.length === 0) {
    return null;
  }

  return (
    <SectionsContainer>
      {sections.map((section) => (
        <SectionCard key={section.label}>
          <SectionHeader>
            <FolderOutlined aria-hidden="true" style={{ fontSize: 14 }} />
            <span>{section.label}</span>
            <span style={{ color: Color.TextSecondary, marginLeft: 'auto' }}>
              {section.files.length} 个文件
            </span>
          </SectionHeader>
          <FileList>
            {section.files.map((file) => (
              <FileRow key={file.filePath}>
                <FileIcon>{file.ext}</FileIcon>
                <span>{file.fileName}</span>
              </FileRow>
            ))}
          </FileList>
        </SectionCard>
      ))}
    </SectionsContainer>
  );
}
