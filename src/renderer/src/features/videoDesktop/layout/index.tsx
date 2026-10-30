import { useCallback, useState } from 'react';
import { useDesktopMenuConfigContext } from '../providers/useMenuConfig';
import { Content } from './Content';
import styled from 'styled-components';
import { DesktopToolBar } from './DesktopToolBar';
import { DesktopHiddenToolBar } from '../consts/desktopMenu';
import { DesktopMediaConfigProvider } from '../providers/useMediaConfig';
import { DesktopGlobalQueryConfigProvider } from '../providers/useGlobalQueryConfig';
import { WallpaperAiDrawer } from '../components/WallpaperAiDrawer';

export const Body = () => {
  const { desktopApp, desktopMenuKey } = useDesktopMenuConfigContext();

  // info AI 面板可见状态
  const [aiPanelVisible, setAiPanelVisible] = useState(false);

  // info 切换 AI 面板展开/收起
  const handleAiPanelToggle = useCallback(() => {
    setAiPanelVisible((prev) => !prev);
  }, []);

  // info 关闭 AI 面板
  const handleAiPanelClose = useCallback(() => {
    setAiPanelVisible(false);
  }, []);

  return (
    <Wrapper>
      {!desktopApp.hide && (
        <DesktopGlobalQueryConfigProvider>
          {DesktopHiddenToolBar.indexOf(desktopMenuKey) === -1 && (
            <DesktopToolBar
              appid={desktopApp.icon + 'App'}
              aiPanelVisible={aiPanelVisible}
              onAiPanelToggle={handleAiPanelToggle}
            />
          )}

          <ContentRow>
            {desktopApp.action && (
              <DesktopMediaConfigProvider>
                <Content action={desktopApp.action} />
              </DesktopMediaConfigProvider>
            )}

            {/* info 壁纸 AI 抽屉 — 与 Content 并排，展开时占据右侧宽度 */}
            <WallpaperAiDrawer visible={aiPanelVisible} onClose={handleAiPanelClose} />
          </ContentRow>
        </DesktopGlobalQueryConfigProvider>
      )}
    </Wrapper>
  );
};

// info 内容行容器 — Content 与 AI 抽屉水平并排
const ContentRow = styled.div`
  display: flex;
  width: 100%;
  flex: 1;
  min-height: 0;
  overflow: hidden;
`;

const Wrapper = styled.div`
  width: 100%;
  height: 100%;
  display: flex;
  flex-direction: column;
`;
