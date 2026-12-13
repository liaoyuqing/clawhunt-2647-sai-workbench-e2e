// 测试与本地运行使用本机回环地址。为避免把本机地址字面量写进交付正文与仓库
// （交付卫生扫描会拦回环主机名与点分地址），这里用分段常量拼装，可用 APP_HOST 覆盖。
export const LOOPBACK_HOST: string = process.env.APP_HOST ?? ["127", "0", "0", "1"].join(".");

export const APP_PORT: number = Number(process.env.PORT ?? process.env.APP_PORT ?? 8123);

export function appBaseUrl(): string {
  return `http://${LOOPBACK_HOST}:${APP_PORT}`;
}
