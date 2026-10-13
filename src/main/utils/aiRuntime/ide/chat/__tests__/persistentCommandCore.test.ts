/**
 * 常驻命令识别回归：dev server / watcher 类判为常驻；
 * 一次性构建与普通短命令不判常驻（避免误伤正常等待语义）。
 */
import { isLikelyPersistentCommand } from '../persistentCommandCore';

describe('isLikelyPersistentCommand', () => {
	it('dev server / watcher / 服务类命令判为常驻', () => {
		expect(isLikelyPersistentCommand('pnpm dev')).toBe(true);
		expect(isLikelyPersistentCommand('pnpm start:debug:ide')).toBe(true);
		expect(isLikelyPersistentCommand('npm run start')).toBe(true);
		expect(isLikelyPersistentCommand('vite')).toBe(true);
		expect(isLikelyPersistentCommand('next dev')).toBe(true);
		expect(isLikelyPersistentCommand('nodemon server.js')).toBe(true);
		expect(isLikelyPersistentCommand('node build.js --watch')).toBe(true);
	});

	it('一次性构建与普通命令不算常驻', () => {
		expect(isLikelyPersistentCommand('vite build')).toBe(false);
		expect(isLikelyPersistentCommand('pnpm build')).toBe(false);
		expect(isLikelyPersistentCommand('pnpm test')).toBe(false);
		expect(isLikelyPersistentCommand('git status')).toBe(false);
		expect(isLikelyPersistentCommand('')).toBe(false);
	});
});
