import { useCallback } from 'react';
import { useArtifactPanelStore } from '../../features/openclaw/stores/artifact-panel';

export const WebBrowserAnchor = () => {
  const registerAnchor = useCallback((anchor: HTMLDivElement | null) => {
    useArtifactPanelStore.getState().setWebBrowserAnchor(anchor);
  }, []);

  return (
    <div
      ref={registerAnchor}
      id="openclaw-web-browser-anchor"
      style={{ position: 'absolute', width: 0, height: 0 }}
    />
  );
};