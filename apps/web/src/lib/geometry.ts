export const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));
/** Snaps angles within 4 degrees of 0 (including negative angles like -2) to exact 0. */
export const snapAngle = (angle: number) => {
  const normalized = ((angle % 360) + 360) % 360;
  return normalized < 4 || normalized > 356 ? 0 : angle;
};
export const pageWidth = (vw: number, vh: number) => Math.min(vw * (vw < 720 ? .86 : .43), (vh - 150) * .7, 430);
export const placement = (i: number) => ({ x: [36, 64, 50][i % 3], y: 26 + (i * 19) % 52, w: 56, angle: [-3, 3, -1][i % 3] });
export const leafCount = (lastPage: number) => Math.max(4, Math.ceil((lastPage + 2) / 2) + 2);
