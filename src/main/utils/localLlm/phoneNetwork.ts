/**
 * 手机监听地址：优先 Tailscale IPv4（100.64.0.0/10），没有则退回本机局域网 IPv4。
 */
import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { networkInterfaces, type NetworkInterfaceInfo } from 'node:os';
import path from 'node:path';

// Tailscale 给每台设备的地址在 100.64.0.0/10
export function isTailscaleIPv4(address: string): boolean {
  const [a, b] = address.split('.').map(Number);
  return a === 100 && b >= 64 && b <= 127;
}

// 本机非回环 IPv4 地址
function localIPv4s(ifaces: NodeJS.Dict<NetworkInterfaceInfo[]>): string[] {
  return Object.entries(ifaces).flatMap(([, list]) =>
    (list ?? []).filter((i) => i.family === 'IPv4' && !i.internal).map((i) => i.address),
  );
}

// Tailscale 地址（有适配器名优先）
export function tailscaleAddresses(
  ifaces: NodeJS.Dict<NetworkInterfaceInfo[]> = networkInterfaces(),
): string[] {
  const candidates = Object.entries(ifaces).flatMap(([name, list]) =>
    (list ?? [])
      .filter((i) => i.family === 'IPv4' && !i.internal && isTailscaleIPv4(i.address))
      .map((i) => ({ name, address: i.address })),
  );
  const named = candidates.filter((c) => /tailscale/i.test(c.name));
  return [...new Set((named.length ? named : candidates).map((c) => c.address))];
}

// 监听地址：Tailscale 优先，退回局域网 IPv4
export function phoneListenAddresses(
  ifaces: NodeJS.Dict<NetworkInterfaceInfo[]> = networkInterfaces(),
): string[] {
  const ts = tailscaleAddresses(ifaces);
  if (ts.length) return ts;
  return localIPv4s(ifaces).filter((a) => /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(a));
}

// tailscale.exe 路径
function tailscaleExe(): string {
  const installed = path.join(process.env.ProgramFiles ?? 'C:\\Program Files', 'Tailscale', 'tailscale.exe');
  return existsSync(installed) ? installed : 'tailscale';
}

// MagicDNS 名（拿不到返回 undefined）
export function tailscaleDnsName(): Promise<string | undefined> {
  return new Promise((resolve) => {
    execFile(
      tailscaleExe(),
      ['status', '--json', '--peers=false'],
      { timeout: 5000, windowsHide: true },
      (error, stdout) => {
        if (error) return resolve(undefined);
        try {
          const name = (JSON.parse(stdout) as { Self?: { DNSName?: string } }).Self?.DNSName;
          resolve(name ? name.replace(/\.$/, '') : undefined);
        } catch {
          resolve(undefined);
        }
      },
    );
  });
}
