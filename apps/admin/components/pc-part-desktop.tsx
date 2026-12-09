'use client';

import type RFB from '@novnc/novnc';
import { Button } from '@sheepfold/ui/components/button';
import { useEffect, useRef, useState } from 'react';
import { Panel, PanelHead } from '@/components/console/panel';
import { Pill, type PillTone } from '@/components/console/pill';

// 要和 scripts/tailnet-access.sh 里转给 wayvnc 的路径一致
const PC_PART_DESKTOP_PATH = '/pc-part-desktop';

type Link = 'connecting' | 'connected' | 'closed';

const LINK: Record<Link, { word: string; tone: PillTone }> = {
  connecting: { word: '连接中', tone: 'default' },
  connected: { word: '已连上', tone: 'ok' },
  closed: { word: '没连上', tone: 'bad' },
};

export function PcPartDesktop({ url, busy }: { url?: string; busy: boolean }) {
  const screen = useRef<HTMLDivElement>(null);
  const client = useRef<RFB | null>(null);
  const [link, setLink] = useState<Link>('connecting');
  const [failure, setFailure] = useState<string | null>(null);
  const [operating, setOperating] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let cancelled = false;
    let rfb: RFB | null = null;
    import('@novnc/novnc')
      .then(({ default: Client }) => {
        if (cancelled || !screen.current) return;
        const scheme = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
        rfb = new Client(
          screen.current,
          url ?? `${scheme}//${window.location.host}${PC_PART_DESKTOP_PATH}`,
          {
            shared: true,
          },
        );
        rfb.scaleViewport = true;
        rfb.viewOnly = true;
        rfb.background = 'transparent';
        rfb.addEventListener('connect', () => setLink('connected'));
        rfb.addEventListener('disconnect', (event) => {
          setLink('closed');
          setOperating(false);
          if (!(event as CustomEvent<{ clean: boolean }>).detail.clean) {
            setFailure(
              '连不上采价桌面：看看运行机上的 sheepfold-pcpart-vnc 在不在跑，或者是不是没从后台的 tailnet 地址打开',
            );
          }
        });
        client.current = rfb;
      })
      .catch((error: unknown) => {
        setLink('closed');
        setFailure(`画面组件没加载出来：${error instanceof Error ? error.message : String(error)}`);
      });
    return () => {
      cancelled = true;
      rfb?.disconnect();
      client.current = null;
    };
  }, [url, attempt]);

  useEffect(() => {
    if (client.current) client.current.viewOnly = busy || !operating;
    if (operating && client.current) client.current.focus();
  }, [busy, operating, link]);

  const reconnect = () => {
    setLink('connecting');
    setFailure(null);
    setOperating(false);
    setAttempt((value) => value + 1);
  };

  const state = LINK[link];
  return (
    <Panel id="pc-part-desktop" className="col-span-12">
      <PanelHead
        title={
          <span className="flex items-center gap-2">
            采价桌面
            <Pill tone={state.tone}>{state.word}</Pill>
          </span>
        }
        sub="运行机上截图式采价用的那个 Chrome 的实时画面。登录京东、装购物党插件并登录，都在这里做"
      />
      <div className="mt-3 flex flex-wrap items-center gap-2 text-xs">
        <Button
          size="sm"
          variant={operating ? 'default' : 'outline'}
          disabled={busy || link !== 'connected'}
          onClick={() => setOperating((value) => !value)}
        >
          {operating ? '操作完了，只看' : '开始操作'}
        </Button>
        <Button size="sm" variant="ghost" onClick={reconnect}>
          重新连接
        </Button>
        <span className="text-muted-foreground">
          {busy
            ? '采价正在进行，只能看'
            : operating
              ? '鼠标和键盘会发到那个 Chrome 上；做完点「操作完了，只看」'
              : '现在只看；点「开始操作」以后才能点、打字'}
        </span>
      </div>
      <div
        ref={screen}
        className="mt-3 aspect-video w-full overflow-hidden rounded-[12px] border-[2.5px] border-foreground bg-muted"
      />
      {failure ? <p className="mt-2 text-xs text-destructive">{failure}</p> : null}
    </Panel>
  );
}
