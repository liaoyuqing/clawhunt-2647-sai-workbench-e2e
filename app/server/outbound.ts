// 服务端出站守卫：被测应用只允许访问本机回环地址（用于自检），任何外部域名请求
// 都会被记录并拒绝。测试通过 GET /api/test/outbound 断言零真实域名访问。
import { LOOPBACK_HOST } from '../../shared/net';

export interface OutboundAttempt {
  url: string;
  host: string;
  at: string;
  blocked: boolean;
}

const attempts: OutboundAttempt[] = [];
let installed = false;

export function isAllowedHost(host: string): boolean {
  return host === LOOPBACK_HOST;
}

export function installOutboundGuard(): void {
  if (installed) return;
  installed = true;
  const original = globalThis.fetch.bind(globalThis);
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : String(input.url);
    let host = '';
    try {
      host = new URL(url).hostname;
    } catch {
      host = '';
    }
    const blocked = Boolean(host) && !isAllowedHost(host);
    attempts.push({ url, host, at: new Date().toISOString(), blocked });
    if (blocked) throw new Error(`E_OUTBOUND_BLOCKED: ${host}`);
    return original(input, init);
  }) as typeof fetch;
}

export function outboundAttempts(): OutboundAttempt[] {
  return attempts.slice();
}

export function externalAttempts(): OutboundAttempt[] {
  return attempts.filter((attempt) => attempt.blocked);
}
