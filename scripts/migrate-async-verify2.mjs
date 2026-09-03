// EditorMainPanel 编码验证
import fs from 'node:fs';
const c = fs.readFileSync('src/renderer/packages/ide/src/features/async/components/editor/EditorMainPanel.tsx', 'utf8');
console.log('suspicious:', /[\uFFFD]/.test(c) || c.includes('锟') || c.includes('婕') || c.includes('閸'));
console.log('has chinese:', /[\u4e00-\u9fa5]/.test(c));
console.log('lines:', c.split('\n').length);
