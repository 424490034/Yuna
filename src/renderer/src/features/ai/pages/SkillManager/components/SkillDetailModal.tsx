// info Skill 详情弹窗组件
// info 展示 Skill 的完整信息和安装按钮
import React, { useCallback } from 'react';
import { Button, Divider } from 'antd';
import {
  DownloadOutlined,
  CheckCircleOutlined,
  UserOutlined,
  LoadingOutlined,
} from '@ant-design/icons';
import { Modal } from '../../../../../components/Modal';
import styled from 'styled-components';
import { Color } from '../../../../../styles/Color';
import { FontSize } from '../../../../../styles/FontSize';
import { FontWeight } from '../../../../../styles/FontWeight';
import type { MarketSkill } from '../../../../../apis/aiRuntime/skillManager';

// info 内容容器
const ContentWrapper = styled.div`
  display: flex;
  flex-direction: column;
  gap: 20px;
  max-height: 400px;
  overflow-y: auto;
  padding-right: 4px;
`;

// info 头部信息
const HeaderSection = styled.div`
  display: flex;
  align-items: flex-start;
  gap: 16px;
`;

// info Skill 大图标
const SkillIconLarge = styled.div`
  width: 64px;
  height: 64px;
  border-radius: 16px;
  background: ${Color.BackgroundPrimary};
  border: 1px solid ${Color.BorderColorTwo};
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 36px;
  flex-shrink: 0;
`;

// info 头部文字
const HeaderText = styled.div`
  display: flex;
  flex-direction: column;
  gap: 6px;
  flex: 1;
`;

// info 名称
const SkillNameLarge = styled.h2`
  font-size: ${FontSize.XXLarge};
  font-weight: ${FontWeight.Bold};
  color: ${Color.TextColor};
  margin: 0;
`;

// info 作者行
const AuthorLine = styled.div`
  display: flex;
  align-items: center;
  gap: 4px;
  font-size: ${FontSize.Medium};
  color: ${Color.TextSecondary};
`;

// info 统计区
const StatsRow = styled.div`
  display: flex;
  align-items: center;
  gap: 20px;
  font-size: ${FontSize.Medium};
  color: ${Color.TextSecondary};
`;

// info 描述区
const DescriptionSection = styled.div`
  font-size: ${FontSize.Medium};
  color: ${Color.TextSecondary};
  line-height: 1.6;
`;

// info 章节标题
const SectionTitle = styled.h4`
  font-size: ${FontSize.Large};
  font-weight: ${FontWeight.Medium};
  color: ${Color.TextColor};
  margin: 0 0 8px;
`;

// info 底部操作
const FooterActions = styled.div`
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 10px;
  padding-top: 12px;
  border-top: 1px solid ${Color.BorderColorTwo};
`;

// info Props
interface SkillDetailModalProps {
  skill: MarketSkill;
  installed: boolean;
  installing: boolean;
  open: boolean;
  onClose: () => void;
  onInstall: (skill: MarketSkill) => void;
}

export const SkillDetailModal: React.FC<SkillDetailModalProps> = ({
  skill,
  installed,
  installing,
  open,
  onClose,
  onInstall,
}) => {
  const handleInstall = useCallback(() => {
    onInstall(skill);
  }, [skill, onInstall]);

  return (
    <Modal title={null} open={open} onCancel={onClose} footer={false} width={560}>
      <ContentWrapper>
        <HeaderSection>
          <SkillIconLarge>🧩</SkillIconLarge>
          <HeaderText>
            <SkillNameLarge>{skill.name}</SkillNameLarge>
            <AuthorLine>
              <UserOutlined style={{ fontSize: 14 }} />
              <span>{skill.author || '未知'}</span>
            </AuthorLine>
          </HeaderText>
        </HeaderSection>

        <StatsRow>
          {skill.version && <span>版本: {skill.version}</span>}
          {skill.downloads !== undefined && (
            <span>📥 {skill.downloads.toLocaleString()} 下载</span>
          )}
          {skill.stars !== undefined && (
            <span>⭐ {skill.stars.toLocaleString()}</span>
          )}
        </StatsRow>

        <Divider style={{ margin: 0 }} />

        <div>
          <SectionTitle>关于</SectionTitle>
          <DescriptionSection>{skill.description || '暂无描述'}</DescriptionSection>
        </div>

        <FooterActions>
          {installed ? (
            <Button disabled icon={<CheckCircleOutlined />} size="middle">
              已安装
            </Button>
          ) : (
            <Button
              type="primary"
              icon={installing ? <LoadingOutlined /> : <DownloadOutlined />}
              onClick={handleInstall}
              loading={installing}
              size="middle"
            >
              {installing ? '安装中...' : '安装'}
            </Button>
          )}
        </FooterActions>
      </ContentWrapper>
    </Modal>
  );
};
