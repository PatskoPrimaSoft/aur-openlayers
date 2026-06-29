import Feature from 'ol/Feature';
import { Point } from 'ol/geom';
import Map from 'ol/Map';
import VectorLayer from 'ol/layer/Vector';
import VectorSource from 'ol/source/Vector';
import View from 'ol/View';

import { createExportImage } from './export-image';

type RenderHandler = () => void;

/** Macrotask pause — lets pending microtasks (promise continuations) settle before the assertion. */
const tick = () => new Promise<void>((resolve) => setTimeout(resolve));

function createMockMap(initialSize: [number, number] | undefined) {
  const calls: string[] = [];
  let pendingRender: RenderHandler | null = null;
  let size = initialSize as number[] | undefined;

  const view = {
    getResolution: () => 5,
    getCenter: () => [0, 0],
    calculateExtent: (_s: number[]) => [-100, -50, 100, 50],
    fit: jasmine.createSpy('fit'),
    setResolution: jasmine.createSpy('setResolution'),
    setCenter: jasmine.createSpy('setCenter'),
  };

  const viewport = document.createElement('div'); // empty → blank size-correct canvas

  const map = {
    getView: () => view,
    getSize: () => size,
    setSize: (s: number[] | undefined) => {
      size = s;
      calls.push('setSize:' + (s ? s.join('x') : 'undef'));
    },
    once: (_type: string, cb: RenderHandler) => {
      pendingRender = cb;
    },
    render: () => calls.push('render'),
    getViewport: () => viewport,
  };

  return {
    map,
    view,
    calls,
    flushRender: () => {
      const cb = pendingRender;
      pendingRender = null;
      cb?.();
    },
  };
}

describe('createExportImage', () => {
  it('resolves a dataURL of the requested format', async () => {
    const mock = createMockMap([200, 100]);
    const exportImage = createExportImage(mock.map as any);
    const p = exportImage({ size: [40, 30], format: 'image/png' });
    await tick();
    mock.flushRender();
    const dataUrl = await p;
    expect(dataUrl.startsWith('data:image/png')).toBe(true);
  });

  it('honors jpeg format', async () => {
    const mock = createMockMap([200, 100]);
    const exportImage = createExportImage(mock.map as any);
    const p = exportImage({ size: [40, 30], format: 'image/jpeg', background: '#ffffff' });
    await tick();
    mock.flushRender();
    const dataUrl = await p;
    expect(dataUrl.startsWith('data:image/jpeg')).toBe(true);
  });

  it('restores size, resolution and center after export', async () => {
    const mock = createMockMap([200, 100]);
    const exportImage = createExportImage(mock.map as any);
    const p = exportImage({ size: [40, 30] });
    await tick();
    mock.flushRender();
    await p;
    expect(mock.calls.filter((c) => c.startsWith('setSize'))).toEqual([
      'setSize:40x30',
      'setSize:200x100',
    ]);
    expect(mock.view.setResolution).toHaveBeenCalledWith(5);
    expect(mock.view.setCenter).toHaveBeenCalledWith([0, 0]);
  });

  it("fit:'currentExtent' fits the captured extent into the target size", async () => {
    const mock = createMockMap([200, 100]);
    const exportImage = createExportImage(mock.map as any);
    const p = exportImage({ size: [40, 30], fit: 'currentExtent' });
    await tick();
    mock.flushRender();
    await p;
    expect(mock.view.fit).toHaveBeenCalledWith([-100, -50, 100, 50], { size: [40, 30] });
  });

  it("fit:'currentResolution' keeps resolution/center (no fit)", async () => {
    const mock = createMockMap([200, 100]);
    const exportImage = createExportImage(mock.map as any);
    const p = exportImage({ size: [40, 30], fit: 'currentResolution' });
    await tick();
    mock.flushRender();
    await p;
    expect(mock.view.fit).not.toHaveBeenCalled();
    expect(mock.view.setResolution).toHaveBeenCalledWith(5);
    expect(mock.view.setCenter).toHaveBeenCalledWith([0, 0]);
  });

  it('serializes concurrent calls (second starts only after first completes)', async () => {
    const mock = createMockMap([200, 100]);
    const exportImage = createExportImage(mock.map as any);

    const p1 = exportImage({ size: [40, 30] });
    const p2 = exportImage({ size: [50, 20] });

    await tick();
    // only the first export has applied its target size so far
    expect(mock.calls.filter((c) => c.startsWith('setSize'))).toEqual(['setSize:40x30']);

    mock.flushRender();
    await p1;
    await tick();
    expect(mock.calls.includes('setSize:50x20')).toBe(true); // second started after first done

    mock.flushRender();
    await p2;

    expect(mock.calls.filter((c) => c.startsWith('setSize'))).toEqual([
      'setSize:40x30',
      'setSize:200x100',
      'setSize:50x20',
      'setSize:200x100',
    ]);
  });

  it('rejects when the map has no size yet', async () => {
    const mock = createMockMap(undefined);
    const exportImage = createExportImage(mock.map as any);
    await expectAsync(exportImage({ size: [40, 30] })).toBeRejectedWithError(/no size/);
  });

  it('queue survives a failed export and resolves the next call', async () => {
    // Prove that a rejection does not poison the serialized queue:
    // the same exportImage function must work correctly after a failure.
    const mock = createMockMap(undefined); // no size → first call rejects immediately
    const exportImage = createExportImage(mock.map as any);

    await expectAsync(exportImage({ size: [40, 30] })).toBeRejectedWithError(/no size/);

    // Give the map a size so the next export can succeed.
    mock.map.setSize([200, 100]);
    const p = exportImage({ size: [40, 30] });
    await tick(); // macrotask boundary: tail.catch resolved, doExport for p is now running
    mock.flushRender(); // fire rendercomplete → composed canvas captured
    const dataUrl = await p;
    expect(dataUrl.startsWith('data:')).toBe(true);
  });

  it('captures a real map view into a non-empty dataURL (smoke)', async () => {
    const target = document.createElement('div');
    target.style.width = '200px';
    target.style.height = '150px';
    document.body.appendChild(target);

    const source = new VectorSource();
    source.addFeature(new Feature(new Point([0, 0])));
    const map = new Map({
      target,
      layers: [new VectorLayer({ source })],
      view: new View({ center: [0, 0], zoom: 2 }),
    });
    map.setSize([200, 150]);

    try {
      const exportImage = createExportImage(map);
      const dataUrl = await exportImage({
        size: [120, 90],
        format: 'image/png',
        background: '#ffffff',
      });
      expect(dataUrl.startsWith('data:image/png')).toBe(true);
      expect(dataUrl.length).toBeGreaterThan(100);
    } finally {
      map.setTarget(undefined);
      document.body.removeChild(target);
    }
  });

  it('concurrent real-Map exports of two different sizes resolve with correct dimensions', async () => {
    // Proves the serialized queue works end-to-end against a real OL Map:
    // two exports fired in parallel produce images of the exact requested sizes.
    const target = document.createElement('div');
    target.style.width = '200px';
    target.style.height = '150px';
    document.body.appendChild(target);

    const source = new VectorSource();
    source.addFeature(new Feature(new Point([0, 0])));
    const map = new Map({
      target,
      layers: [new VectorLayer({ source })],
      view: new View({ center: [0, 0], zoom: 2 }),
    });
    map.setSize([200, 150]);

    const decodeImage = (url: string, expectedW: number, expectedH: number): Promise<void> =>
      new Promise((resolve, reject) => {
        const img = new Image();
        img.onload = () => {
          expect(img.naturalWidth).toBe(expectedW);
          expect(img.naturalHeight).toBe(expectedH);
          resolve();
        };
        img.onerror = () => reject(new Error('Image failed to decode'));
        img.src = url;
      });

    try {
      const exportImage = createExportImage(map);

      // Fire both exports without awaiting between them; queue serializes them.
      const [url1, url2] = await Promise.all([
        exportImage({ size: [120, 90], format: 'image/png', background: '#ffffff' }),
        exportImage({ size: [60, 40], format: 'image/png', background: '#ffffff' }),
      ]);

      expect(url1.startsWith('data:image/png')).toBe(true);
      expect(url2.startsWith('data:image/png')).toBe(true);

      // Decode both images in the real browser and assert pixel dimensions.
      await Promise.all([
        decodeImage(url1, 120, 90),
        decodeImage(url2, 60, 40),
      ]);
    } finally {
      map.setTarget(undefined);
      document.body.removeChild(target);
    }
  }, 20000); // extended timeout: two sequential real rendercomplete cycles
});

