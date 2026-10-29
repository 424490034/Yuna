// info Skill 详情弹窗 — 展示文件树和文件内容
import React, { useState, useCallback, useEffect, useMemo } from 'react';
import { Modal, Tree, Spin, Empty, Typography } from 'antd';
import { getAiWindowContainer } from '../../../../../utils/windowContainer';
import type { DataNode } from 'antd/es/tree';
import styled from 'styled-components';
import { Color } from '../../../../../styles/Color';
import { FontSize } from '../../../../../styles/FontSize';
import {
  useSkillManagerListFiles,
  useSkillManagerReadFile,
  type SkillFileNode,
} from '../../../../../apis/aiRuntime/skillManager';
import type { SkillItem } from '../../../../../apis/aiRuntime/skillManager';

// info 文件内容预览区
const FileContentSection = styled.div`
  margin-top: 16px;
  border-top: 1px solid ${Color.BorderColorTwo};
  padding-top: 16px;
`;

// info 文件名标题
const FileNameTitle = styled.div`
  font-size: ${FontSize.Medium};
  font-weight: 500;
  color: ${Color.TextColor};
  margin-bottom: 8px;
  display: flex;
  align-items: center;
  gap: 8px;
`;

// info 文件内容预览框
const CodePreview = styled.pre`
  max-height: 400px;
  overflow: auto;
  padding: 12px 16px;
  border-radius: 8px;
  background: rgba(0, 0, 0, 0.04);
  border: 1px solid ${Color.BorderColorTwo};
  font-size: ${FontSize.XSmall};
  line-height: 1.5;
  white-space: pre-wrap;
  word-break: break-word;
  margin: 0;
`;

// info SkillDetailModal 组件 Props
interface SkillDetailModalProps {
  open: boolean;
  skill: SkillItem;
  onClose: () => void;
}

// info 将 SkillFileNode 转换为 antd Tree DataNode
function buildTreeData(nodes: SkillFileNode[]): DataNode[] {
  return nodes.map((node) => ({
    key: node.path,
    title: node.name,
    isLeaf: !node.isDirectory,
    children: node.children
      ? buildTreeData(node.children)
      : undefined,
  }));
}

// info Skill 详情弹窗组件
export const SkillDetailModal: React.FC<SkillDetailModalProps> = ({
  open,
  skill,
  onClose,
}) => {
  // info 文件树数据
  const [filesResult, filesFetch] = useSkillManagerListFiles();
  // info 文件内容
  const [, readFileFetch] = useSkillManagerReadFile();

  // info 当前选中的文件路径
  const [selectedFile, setSelectedFile] = useState<string | null>(null);
  // info 当前文件内容
  const [fileContent, setFileContent] = useState<string>('');
  // info 文件加载状态
  const [fileLoading, setFileLoading] = useState(false);

  // info 弹窗打开时加载文件树
  useEffect(() => {
    if (open && skill.slug) {
      filesFetch({ data: { skillId: skill.slug } });
    }
    // info 重置状态
    if (!open) {
      setSelectedFile(null);
      setFileContent('');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, skill.slug]);

  // info 文件树数据
  const treeData = useMemo(() => {
    const files = filesResult?.data?.data?.files;
    if (!files || !Array.isArray(files)) {
      return [];
    }
    return buildTreeData(files);
  }, [filesResult]);

  // info 点击文件节点
  const handleSelect = useCallback(
    async (keys: React.Key[]) => {
      if (keys.length === 0) {
        return;
      }

      const filePath = String(keys[0]);
      setSelectedFile(filePath);
      setFileLoading(true);
      setFileContent('');

      try {
        const res = await readFileFetch({
          data: { skillId: skill.slug, filename: filePath },
        });
        const content = res?.data?.data?.content;
        if (content) {
          setFileContent(content);
        } else {
          setFileContent('（空文件或二进制文件）');
        }
      } catch {
        setFileContent('读取失败');
      } finally {
        setFileLoading(false);
      }
    },
    [readFileFetch, skill.slug],
  );

  // info 文件名提取（从完整路径中取文件名）
  const selectedFileName = useMemo(() => {
    if (!selectedFile) {
      return '';
    }
    const parts = selectedFile.split('/');
    return parts[parts.length - 1] || selectedFile;
  }, [selectedFile]);

  return (
    <Modal
      getContainer={() => getAiWindowContainer()}
      title={`${skill.name} — 文件详情`}
      open={open}
      onCancel={onClose}
      footer={null}
      width={720}
      destroyOnHidden
    >
      {/* 文件树 */}
      {filesResult?.loading ? (
        <div style={{ textAlign: 'center', padding: '40px 0' }}>
          <Spin tip="加载文件列表..." />
        </div>
      ) : treeData.length === 0 ? (
        <Empty description="无文件" />
      ) : (
        <Tree
          treeData={treeData}
          onSelect={handleSelect}
          defaultExpandAll
          showLine
          height={300}
        />
      )}

      {/* 文件内容预览 */}
      {selectedFile && (
        <FileContentSection>
          <FileNameTitle>
            <span>📄 {selectedFileName}</span>
          </FileNameTitle>
          {fileLoading ? (
            <div style={{ textAlign: 'center', padding: '20px 0' }}>
              <Spin size="small" />
            </div>
          ) : (
            <CodePreview>
              <Typography.Text>{fileContent}</Typography.Text>
            </CodePreview>
          )}
        </FileContentSection>
      )}
    </Modal>
  );
};

export default SkillDetailModal;
