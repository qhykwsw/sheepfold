import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const compose = readFileSync(new URL('../../../compose.yaml', import.meta.url), 'utf8');

describe('compose.yaml', () => {
  // 容器里设了 HTTP_PROXY 时，经服务名访问的内部服务不在 NO_PROXY 里就会被转给代理拒掉
  it('经服务名访问的内部服务都在 NO_PROXY 里', () => {
    const services = new Set(
      [...compose.matchAll(/^ {2}([a-z][a-z0-9-]*):$/gm)].map((match) => match[1]!),
    );
    const noProxy = new Set(/^\s+NO_PROXY: ([^$\n]+)/m.exec(compose)![1]!.split(','));
    const called = [
      ...compose.matchAll(/(?:https?|postgres):\/\/(?:[^@/\s]*@)?([a-z][a-z0-9-]*):\d+/g),
    ]
      .map((match) => match[1]!)
      .filter((host) => services.has(host) && host !== 'proxy');
    expect(called.length).toBeGreaterThan(0);
    expect(called.filter((host) => !noProxy.has(host))).toEqual([]);
  });
});
