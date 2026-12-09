export type WechatAuthStatus =
  | { state: 'ok' }
  | { state: 'expired' | 'unreachable'; message: string }
  | { state: 'unconfigured' };
