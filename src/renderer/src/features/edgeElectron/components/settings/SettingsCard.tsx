import { memo, ReactNode } from 'react';
import styled from 'styled-components';
import { Color } from '../../../../styles/Color';
import { FontSize } from '../../../../styles/FontSize';
import { FontWeight } from '../../../../styles/FontWeight';

// info 设置卡片属性
interface SettingsCardProps {
  // info 卡片标题
  title?: string;
  // info 卡片描述
  description?: string;
  // info 卡片内容
  children: ReactNode;
}

// info 设置卡片组件
export const SettingsCard = memo<SettingsCardProps>(({ title, description, children }) => {
  return (
    <CardWrapper>
      {title ? (
        <CardHeader>
          <CardTitle>{title}</CardTitle>
          {description ? <CardDescription>{description}</CardDescription> : null}
        </CardHeader>
      ) : null}
      <CardContent>{children}</CardContent>
    </CardWrapper>
  );
});

SettingsCard.displayName = 'SettingsCard';

// info 设置卡片容器
const CardWrapper = styled.div`
  border: 1px solid ${Color.BorderColor};
  border-radius: 12px;
  background: ${Color.WhiteBg};
  box-shadow: 0 1px 2px rgba(60, 64, 67, 0.12);
  overflow: hidden;
`;

// info 设置卡片头部
const CardHeader = styled.div`
  padding: 18px 20px 8px;
`;

// info 设置卡片标题
const CardTitle = styled.div`
  color: ${Color.BookmarkDrawerTextPrimary};
  font-size: ${FontSize.Medium};
  font-weight: ${FontWeight.Medium};
`;

// info 设置卡片描述
const CardDescription = styled.div`
  margin-top: 6px;
  color: ${Color.BookmarkDrawerTextSecondary};
  font-size: ${FontSize.Small};
  line-height: 1.5;
`;

// info 设置卡片内容
const CardContent = styled.div`
  display: flex;
  flex-direction: column;
`;
