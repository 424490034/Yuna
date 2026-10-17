// info 诊断：列出 CDP 所有页面及其 composer/chat 面板标记计数
import { chromium } from 'playwright-core';

async function main(): Promise<void> {
	const cdpPort = Number(process.argv[2] ?? 9223);
	const browser = await chromium.connectOverCDP(`http://127.0.0.1:${cdpPort}`);
	for (const context of browser.contexts()) {
		for (const page of context.pages()) {
			if (page.isClosed()) continue;
			const info = await page
				.evaluate(() => ({
					url: location.href.slice(0, 120),
					title: document.title,
					composer: document.querySelectorAll('.ref-composer-rich-input').length,
					composerDataUi: document.querySelectorAll('[data-ui="chat.composer"]').length,
					chatPanel: document.querySelectorAll('[class*="chat"]').length,
					rootChildren: document.body.children.length,
					textHead: document.body.innerText.slice(0, 160).replace(/\n+/g, ' | '),
				}))
				.catch((error) => ({ error: String(error) }));
			console.log(JSON.stringify(info));
		}
	}
	await browser.close();
}
main().catch((error) => { console.error(error); process.exit(1); });