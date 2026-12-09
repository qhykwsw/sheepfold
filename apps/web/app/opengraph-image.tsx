import { ImageResponse } from 'next/og';
import { PixelSheep } from '@sheepfold/ui/brand/pixel-sheep';

export const alt = '电子羊圈';
export const size = { width: 1200, height: 630 };
export const contentType = 'image/png';

// 分享图里读不到样式表，颜色照抄 globals.css 的变量
const BG = '#efefef';
const INK = '#1d1c18';
const MUTED = '#55534c';
const BRAND = '#ffc833';

// 不写中文，免得为一张图打包一份中文字体
export default function Image() {
  return new ImageResponse(
    <div
      style={{
        width: '100%',
        height: '100%',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        background: BG,
        color: INK,
      }}
    >
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          width: 240,
          height: 240,
          borderRadius: 56,
          border: `10px solid ${INK}`,
          background: BRAND,
          boxShadow: `14px 14px 0 ${INK}`,
        }}
      >
        <PixelSheep width={160} ink={INK} wool="#ffffff" />
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', marginLeft: 72 }}>
        <div style={{ fontSize: 108, fontWeight: 800, letterSpacing: 6 }}>SHEEPFOLD</div>
        <div style={{ fontSize: 34, letterSpacing: 5, color: MUTED, marginTop: 10 }}>
          A PERSONAL NEWS RADAR
        </div>
      </div>
    </div>,
    size,
  );
}
