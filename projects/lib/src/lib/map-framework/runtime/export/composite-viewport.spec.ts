import { compositeViewport } from './composite-viewport';

function makeLayerCanvas(opts: {
  width: number;
  height: number;
  color: string;
  transform?: string;
  opacity?: string;
}): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = opts.width;
  canvas.height = opts.height;
  const c = canvas.getContext('2d')!;
  c.fillStyle = opts.color;
  c.fillRect(0, 0, opts.width, opts.height);
  canvas.style.transform = opts.transform ?? 'matrix(1,0,0,1,0,0)';
  if (opts.opacity != null) canvas.style.opacity = opts.opacity;
  return canvas;
}

function makeViewport(canvases: HTMLCanvasElement[]): HTMLElement {
  const viewport = document.createElement('div');
  for (const canvas of canvases) {
    const layer = document.createElement('div');
    layer.className = 'ol-layer';
    layer.appendChild(canvas);
    viewport.appendChild(layer);
  }
  return viewport;
}

function pixel(canvas: HTMLCanvasElement, x: number, y: number): [number, number, number, number] {
  const d = canvas.getContext('2d')!.getImageData(x, y, 1, 1).data;
  return [d[0], d[1], d[2], d[3]];
}

describe('compositeViewport', () => {
  it('composites only canvases within the given viewport (not document-wide)', () => {
    const target = makeViewport([makeLayerCanvas({ width: 10, height: 10, color: '#ff0000' })]);
    const other = makeViewport([makeLayerCanvas({ width: 10, height: 10, color: '#0000ff' })]);
    document.body.appendChild(target);
    document.body.appendChild(other);
    try {
      const out = compositeViewport(target, [10, 10]);
      const [r, , b] = pixel(out, 5, 5);
      expect(r).toBe(255); // target red present
      expect(b).toBe(0); // other (blue) absent — proves viewport scoping
    } finally {
      document.body.removeChild(target);
      document.body.removeChild(other);
    }
  });

  it('produces a canvas of exactly the requested size', () => {
    const vp = makeViewport([makeLayerCanvas({ width: 10, height: 10, color: '#ff0000' })]);
    const out = compositeViewport(vp, [120, 90]);
    expect(out.width).toBe(120);
    expect(out.height).toBe(90);
  });

  it('fills background under the layers', () => {
    const vp = makeViewport([makeLayerCanvas({ width: 10, height: 10, color: '#ff0000' })]);
    const out = compositeViewport(vp, [20, 20], { background: '#ffffff' });
    expect(pixel(out, 15, 15)).toEqual([255, 255, 255, 255]); // outside layer → white
    expect(pixel(out, 5, 5)).toEqual([255, 0, 0, 255]); // inside layer → red over white
  });

  it('applies parent-layer opacity', () => {
    const canvas = makeLayerCanvas({ width: 10, height: 10, color: '#ff0000' });
    const viewport = document.createElement('div');
    const layer = document.createElement('div');
    layer.className = 'ol-layer';
    layer.style.opacity = '0.5';
    layer.appendChild(canvas);
    viewport.appendChild(layer);
    const out = compositeViewport(viewport, [10, 10], { background: '#ffffff' });
    const [r, g, b] = pixel(out, 5, 5); // red @50% over white ≈ (255,128,128)
    expect(r).toBe(255);
    expect(g).toBeGreaterThan(100);
    expect(g).toBeLessThan(160);
    expect(b).toBeGreaterThan(100);
    expect(b).toBeLessThan(160);
  });

  it('applies the per-canvas transform matrix', () => {
    const canvas = makeLayerCanvas({
      width: 10,
      height: 10,
      color: '#ff0000',
      transform: 'matrix(1,0,0,1,10,10)', // translate by (10,10)
    });
    const vp = makeViewport([canvas]);
    const out = compositeViewport(vp, [30, 30], { background: '#ffffff' });
    expect(pixel(out, 2, 2)).toEqual([255, 255, 255, 255]); // top-left still background
    expect(pixel(out, 15, 15)).toEqual([255, 0, 0, 255]); // red shifted into (10..19)
  });

  it('skips canvases with zero width', () => {
    const empty = document.createElement('canvas');
    empty.width = 0;
    empty.height = 0;
    empty.style.transform = 'matrix(1,0,0,1,0,0)';
    const vp = makeViewport([empty]);
    const out = compositeViewport(vp, [10, 10], { background: '#ffffff' });
    expect(pixel(out, 5, 5)).toEqual([255, 255, 255, 255]); // nothing drawn → background
  });

  it('skips a canvas with positive width but zero height (prevents NaN transform)', () => {
    // Guard: canvas.width > 0 but canvas.height === 0 must also be skipped,
    // otherwise the fallback matrix scale (parseFloat(style.height) || canvas.height) / canvas.height = 0/0 = NaN
    // which corrupts the transform matrix passed to ctx.setTransform.
    const empty = document.createElement('canvas');
    empty.width = 10;
    empty.height = 0;
    empty.style.transform = 'matrix(1,0,0,1,0,0)';
    const vp = makeViewport([empty]);
    const out = compositeViewport(vp, [10, 10], { background: '#ffffff' });
    expect(pixel(out, 5, 5)).toEqual([255, 255, 255, 255]); // nothing drawn → background
  });

  it('composites a canvas with class ol-layer directly on it (no wrapper div)', () => {
    // Exercises the `canvas.ol-layer` selector arm, not `.ol-layer canvas`.
    const canvas = makeLayerCanvas({ width: 10, height: 10, color: '#00ff00' });
    canvas.className = 'ol-layer'; // class directly on the canvas, NOT on a parent div
    const viewport = document.createElement('div');
    viewport.appendChild(canvas); // canvas is a direct child of viewport
    const out = compositeViewport(viewport, [10, 10], { background: '#ffffff' });
    const [r, g] = pixel(out, 5, 5);
    expect(g).toBe(255); // green canvas was composited
    expect(r).toBe(0);
  });

  it('returns a size-correct canvas for a viewport with no layers', () => {
    const vp = document.createElement('div');
    const out = compositeViewport(vp, [40, 25], { background: '#ffffff' });
    expect(out.width).toBe(40);
    expect(out.height).toBe(25);
    expect(pixel(out, 20, 12)).toEqual([255, 255, 255, 255]);
  });
});
