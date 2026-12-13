// 被测应用入口：安装出站守卫 → 初始化基础账号 → 监听回环地址。
import { buildApp } from './app';
import { ensureBaseUsers } from './store';
import { installOutboundGuard } from './outbound';
import { APP_PORT, LOOPBACK_HOST } from '../../shared/net';

installOutboundGuard();
ensureBaseUsers();

const app = await buildApp();
try {
  await app.listen({ port: APP_PORT, host: LOOPBACK_HOST });
  process.stdout.write(`[sai-workbench] ready on port ${APP_PORT}\n`);
} catch (error) {
  process.stderr.write(`[sai-workbench] failed: ${(error as Error).message}\n`);
  process.exit(1);
}
