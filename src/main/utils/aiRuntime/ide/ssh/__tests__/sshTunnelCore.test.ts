/**
 * @jest-environment node
 */
import { buildSshTunnelPlan } from '../sshTunnelCore';

describe('buildSshTunnelPlan', () => {
	it('无跳板与代理命令时返回 none', () => {
		expect(buildSshTunnelPlan({ targetHost: 'app.example', targetPort: 22 })).toEqual({ kind: 'none' });
	});

	it('单跳跳板用 -W 转发到目标', () => {
		const plan = buildSshTunnelPlan({
			targetHost: 'app.example',
			targetPort: 22,
			jumpHost: 'deploy@bastion.example',
		});
		expect(plan).toEqual({
			kind: 'command',
			command: 'ssh',
			args: ['-W', 'app.example:22', '-o', 'BatchMode=yes', 'deploy@bastion.example'],
			shell: false,
		});
	});

	it('多级跳板把前序跳点交给 -J', () => {
		const plan = buildSshTunnelPlan({
			targetHost: 'app.example',
			targetPort: 2200,
			jumpHost: 'a.example,b.example',
		});
		expect(plan).toEqual({
			kind: 'command',
			command: 'ssh',
			args: ['-W', 'app.example:2200', '-o', 'BatchMode=yes', '-J', 'a.example', 'b.example'],
			shell: false,
		});
	});

	it('ProxyCommand 展开 %h/%p/%r 并走 shell', () => {
		const plan = buildSshTunnelPlan({
			targetHost: '10.0.0.8',
			targetPort: 2222,
			targetUser: 'deploy',
			proxyCommand: 'nc %h %p --user %r',
			platform: 'linux',
		});
		expect(plan).toEqual({
			kind: 'command',
			command: '/bin/sh',
			args: ['-c', 'nc 10.0.0.8 2222 --user deploy'],
			shell: false,
		});
	});

	it('ProxyJump 优先于 ProxyCommand（与 OpenSSH 生效顺序一致）', () => {
		const plan = buildSshTunnelPlan({
			targetHost: 'app.example',
			targetPort: 22,
			jumpHost: 'bastion.example',
			proxyCommand: 'nc %h %p',
		});
		expect(plan.kind).toBe('command');
		expect(plan.kind === 'command' ? plan.args : []).toContain('bastion.example');
	});

	it('拒绝含控制字符或选项样式的主机/跳板值', () => {
		expect(buildSshTunnelPlan({ targetHost: 'bad host', targetPort: 22 })).toMatchObject({ kind: 'invalid' });
		expect(
			buildSshTunnelPlan({ targetHost: 'app.example', targetPort: 22, jumpHost: '-oProxyCommand=x' })
		).toMatchObject({ kind: 'invalid' });
		expect(
			buildSshTunnelPlan({ targetHost: 'app.example', targetPort: 22, jumpHost: 'a\nb' })
		).toMatchObject({ kind: 'invalid' });
		expect(
			buildSshTunnelPlan({ targetHost: 'app.example', targetPort: 22, proxyCommand: '  ' })
		).toMatchObject({ kind: 'invalid' });
	});

	it('端口越界拒绝', () => {
		expect(buildSshTunnelPlan({ targetHost: 'app.example', targetPort: 0 })).toMatchObject({ kind: 'invalid' });
		expect(buildSshTunnelPlan({ targetHost: 'app.example', targetPort: 70000 })).toMatchObject({ kind: 'invalid' });
	});
});
