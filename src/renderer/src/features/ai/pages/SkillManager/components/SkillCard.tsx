// info Skills 市场卡片组件
// info 展示单个 Skill 的摘要信息和安装操作
import React, { useCallback } from 'react';
import { Button, Tooltip } from 'antd';
import {
  DownloadOutlined,
  CheckCircleOutlined,
  UserOutlined,
  LoadingOutlined,
} from '@ant-design/icons';
import styled from 'styled-components';
import { Color } from '../../../../../styles/Color';
import { FontSize } from '../../../../../styles/FontSize';
import { FontWeight } from '../../../../../styles/FontWeight';
import type { MarketSkill } from '../../../../../apis/aiRuntime/skillManager';

// info 卡片容器
const CardWrapper = styled.div`
  display: flex;
  flex-direction: column;
  padding: 20px;
  border-radius: 16px;
  border: 1px solid ${Color.BorderColorTwo};
  background: rgba(255, 255, 255, 0.6);
  backdrop-filter: blur(10px);
  cursor: pointer;
  transition: all 0.2s ease;
  gap: 12px;

  &:hover {
    border-color: ${Color.Primary};
    box-shadow: 0 4px 16px rgba(0, 0, 0, 0.06);
    transform: translateY(-2px);
  }
`;

// info 卡片头部（图标 + 名称区）
const CardHeader = styled.div`
  display: flex;
  align-items: flex-start;
  gap: 12px;
`;

// info Skill 图标
const SkillIcon = styled.div`
  width: 44px;
  height: 44px;
  border-radius: 12px;
  background: ${Color.BackgroundPrimary};
  border: 1px solid ${Color.BorderColorTwo};
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 24px;
  flex-shrink: 0;
`;

// info 名称和作者区
const NameSection = styled.div`
  display: flex;
  flex-direction: column;
  gap: 2px;
  flex: 1;
  overflow: hidden;
`;

// info Skill 名称
const SkillName = styled.span`
  font-size: ${FontSize.Large};
  font-weight: ${FontWeight.Medium};
  color: ${Color.TextColor};
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
`;

// info 作者行
const AuthorRow = styled.div`
  display: flex;
  align-items: center;
  gap: 4px;
  font-size: ${FontSize.Small};
  color: ${Color.TextSecondary};
`;

// info Skill 描述
const Description = styled.p`
  font-size: ${FontSize.Medium};
  color: ${Color.TextSecondary};
  margin: 0;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
  line-height: 1.5;
  flex: 1;
`;

// info 卡片底部（标签 + 操作区）
const CardFooter = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
`;

// info 统计信息
const StatsRow = styled.div`
  display: flex;
  align-items: center;
  gap: 12px;
  font-size: ${FontSize.Small};
  color: ${Color.TextDesc};
`;

// info SkillCard 组件 Props
interface SkillCardProps {
  // info Skill 数据
  skill: MarketSkill;
  // info 是否已安装
  installed: boolean;
  // info 是否正在安装
  installing: boolean;
  // info 点击查看详情回调
  onShowDetail: (skill: MarketSkill) => void;
  // info 点击安装回调
  onInstall: (skill: MarketSkill) => void;
}

// info Skills 市场卡片组件
export const SkillCard: React.FC<SkillCardProps> = ({
  skill,
  installed,
  installing,
  onShowDetail,
  onInstall,
}) => {
  // info 点击卡片查看详情
  const handleClick = useCallback(() => {
    onShowDetail(skill);
  }, [skill, onShowDetail]);

  // info 点击安装按钮
  const handleInstall = useCallback(
    (e: React.MouseEvent) => {
      e.stopPropagation();
      onInstall(skill);
    },
    [skill, onInstall],
  );

  return (
    <CardWrapper onClick={handleClick}>
      {/* 头部 */}
      <CardHeader>
        <SkillIcon>🧩</SkillIcon>
        <NameSection>
          <SkillName>{skill.name}</SkillName>
          <AuthorRow>
            <UserOutlined style={{ fontSize: 12 }} />
            <span>{skill.author || '未知'}</span>
          </AuthorRow>
        </NameSection>
      </CardHeader>

      {/* 描述 */}
      <Description>{skill.description || '暂无描述'}</Description>

      {/* 底部 */}
      <CardFooter>
        <StatsRow>
          {skill.version && <span>v{skill.version}</span>}
          {skill.downloads !== undefined && (
            <span>📥 {skill.downloads.toLocaleString()}</span>
          )}
        </StatsRow>

        {installed ? (
          <Tooltip title="已安装">
            <Button
              size="small"
              disabled
              icon={<CheckCircleOutlined />}
              style={{ borderRadius: 8 }}
            >
              已安装
            </Button>
          </Tooltip>
        ) : installing ? (
          <Button
            type="primary"
            size="small"
            loading
            icon={<LoadingOutlined />}
            style={{ borderRadius: 8 }}
          >
            安装中
          </Button>
        ) : (
          <Button
            type="primary"
            size="small"
            icon={<DownloadOutlined />}
            onClick={handleInstall}
            style={{ borderRadius: 8 }}
          >
            安装
          </Button>
        )}
      </CardFooter>
    </CardWrapper>
  );
};
