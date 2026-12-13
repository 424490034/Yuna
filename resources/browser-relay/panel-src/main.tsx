// info 侧栏 React 版挂载入口：把根组件渲染到 #root
import { createRoot } from 'react-dom/client';
import { App } from './App';

const container = document.getElementById('root');
if (container) {
  createRoot(container).render(<App />);
}
