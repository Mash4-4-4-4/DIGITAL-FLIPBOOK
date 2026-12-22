import { describe, expect, it } from 'vitest';
import { clamp, leafCount, pageWidth, placement, snapAngle } from '../apps/web/src/lib/geometry';
import { stickerStartWidth } from '../apps/web/src/features/stickers/registry';

describe('scrapbook geometry', () => {
  it('clamps item centres and widths to limits', () => {
    expect(clamp(102, 4, 96)).toBe(96);
    expect(clamp(-2, 4, 96)).toBe(4);
  });

  it('snaps angles within four degrees of zero including negative angles', () => {
    expect(snapAngle(3)).toBe(0);
    expect(snapAngle(-2)).toBe(0);
    expect(snapAngle(5)).toBe(5);
    expect(snapAngle(-5)).toBe(-5);
    expect(snapAngle(358)).toBe(0);
  });

  it('sizes pages for phone and desktop viewports', () => {
    expect(pageWidth(390, 844)).toBeCloseTo(335.4);
    expect(pageWidth(1440, 1000)).toBe(430);
  });

  it('places memories with reference staggering', () => {
    expect(placement(0)).toEqual({ x: 36, y: 26, w: 56, angle: -3 });
    expect(placement(3)).toEqual({ x: 36, y: 31, w: 56, angle: -3 });
  });

  it('keeps four leaves and extends for saved pages', () => {
    expect(leafCount(0)).toBe(4);
    expect(leafCount(10)).toBe(8);
  });

  it('applies tall-strip and explicit manifest width rules for stickers', () => {
    expect(
      stickerStartWidth({ id: 'scrap-07', label: 'Scrap 07', packId: 'scraps', src: '', aspect: '25:174' as unknown as number }, 'scraps'),
    ).toBe(8);
    expect(
      stickerStartWidth({ id: 'xmas-01', label: 'Christmas 01', packId: 'christmas', src: '', aspect: '736:1263' as unknown as number, width: 55 }, 'christmas'),
    ).toBe(55);
    expect(
      stickerStartWidth({ id: 'cd-01', label: 'CD 01', packId: 'cds', src: '', aspect: '1:1' as unknown as number }, 'cds'),
    ).toBe(32);
  });
});
