# Map `exportImage` Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add a first-class `MapContext.exportImage(options): Promise<string>` that snapshots the current map view into a raster dataURL, scoped to the map's own viewport.

**Architecture:** A pure `compositeViewport()` function composites only the canvases inside a given `viewport` (fixing the document-wide capture bug). A `createExportImage(map)` factory orchestrates `snapshot → setSize → fit → await rendercomplete → composite → restore`, serializing concurrent calls via a promise queue held in its closure. `createMapContext` delegates to it. Logic lives in a new `runtime/export/` module for isolation and deterministic (render-free) testing.

**Tech Stack:** Angular 19, OpenLayers 6.5 (`ol`), TypeScript (strict), Jasmine + Karma.

## Global Constraints

- **Output size = exactly `options.size`** — no `× devicePixelRatio`, no `pixelRatio` option (seam left for later).
- **Return type:** `Promise<string>` (dataURL). No result-object wrapper.
- **Reentrancy:** concurrent `exportImage` calls are **serialized** (queue in the `createExportImage` closure).
- **`public-api.ts` is NOT modified** — types flow via `public/types.ts` → `map-framework/index.ts` (`export * from './public/types'`) → `public-api.ts`.
- **No new dependencies.**
- **TypeScript strict** is on (`strict`, `noImplicitOverride`, `noImplicitReturns`, `noPropertyAccessFromIndexSignature`). Access index signatures with brackets (`ctx.layers['id']`), guard nullable OL getters (`getResolution()`, `getCenter()`, `getSize()`).
- **Lib tests** run with: `ng test lib --watch=false --browsers=ChromeHeadless` (add `--include='**/<file>.spec.ts'` to focus a single spec). Plain `ng test lib` runs in watch mode with headed Chrome.
- Composite logic mirrors the official OpenLayers "export map/pdf" example: per-canvas `globalAlpha` from parent `opacity`, per-canvas `setTransform` from `style.transform`.

---

### Task 1: Pure `compositeViewport`

**Files:**
- Create: `projects/lib/src/lib/map-framework/runtime/export/composite-viewport.ts`
- Test: `projects/lib/src/lib/map-framework/runtime/export/composite-viewport.spec.ts`

**Interfaces:**
- Consumes: nothing (pure DOM/canvas).
- Produces:
  - `type CompositeOptions = { background?: string }`
  - `function compositeViewport(viewport: HTMLElement, size: [number, number], opts?: CompositeOptions): HTMLCanvasElement` — composites `.ol-layer canvas` found **within `viewport`** into a new canvas sized exactly `size`.

- [ ] **Step 1: Write the failing tests**

Create `projects/lib/src/lib/map-framework/runtime/export/composite-viewport.spec.ts`:

```typescript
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

  it('returns a size-correct canvas for a viewport with no layers', () => {
    const vp = document.createElement('div');
    const out = compositeViewport(vp, [40, 25], { background: '#ffffff' });
    expect(out.width).toBe(40);
    expect(out.height).toBe(25);
    expect(pixel(out, 20, 12)).toEqual([255, 255, 255, 255]);
  });
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `ng test lib --watch=false --browsers=ChromeHeadless --include='**/composite-viewport.spec.ts'`
Expected: FAIL — `Cannot find module './composite-viewport'` (file does not exist yet).

- [ ] **Step 3: Write the implementation**

Create `projects/lib/src/lib/map-framework/runtime/export/composite-viewport.ts`:

```typescript
/**
 * Опции композита вида карты.
 */
export type CompositeOptions = {
  /** Фон, заливается ПОД слоями (для jpeg / прозрачных зазоров тайлов). */
  background?: string;
};

/**
 * Композитит canvas'ы ОДНОГО viewport карты в офскрин-canvas заданного размера.
 *
 * Берёт только `.ol-layer canvas` внутри переданного `viewport` (а не из всего
 * документа), применяя per-canvas `opacity` родителя и матрицу `style.transform`
 * по образцу официального примера экспорта OpenLayers. Размер результата всегда
 * равен `[width, height]`; high-DPR backing слоёв ужимается в него через матрицу.
 */
export function compositeViewport(
  viewport: HTMLElement,
  [width, height]: [number, number],
  opts: CompositeOptions = {},
): HTMLCanvasElement {
  const out = document.createElement('canvas');
  out.width = width;
  out.height = height;
  const ctx = out.getContext('2d')!;

  if (opts.background) {
    ctx.fillStyle = opts.background;
    ctx.fillRect(0, 0, width, height);
  }

  const canvases = viewport.querySelectorAll<HTMLCanvasElement>(
    '.ol-layer canvas, canvas.ol-layer',
  );
  canvases.forEach((canvas) => {
    if (canvas.width === 0) return;
    const parent = canvas.parentNode as HTMLElement | null;

    const opacity = parent?.style.opacity || canvas.style.opacity;
    ctx.globalAlpha = opacity === '' ? 1 : Number(opacity);

    const transform = canvas.style.transform;
    const match = transform ? transform.match(/^matrix\(([^)]+)\)$/) : null;
    const matrix = match
      ? match[1].split(',').map(Number)
      : [
          (parseFloat(canvas.style.width) || canvas.width) / canvas.width,
          0,
          0,
          (parseFloat(canvas.style.height) || canvas.height) / canvas.height,
          0,
          0,
        ];
    ctx.setTransform(matrix[0], matrix[1], matrix[2], matrix[3], matrix[4], matrix[5]);

    const bgColor = parent?.style.backgroundColor;
    if (bgColor) {
      ctx.fillStyle = bgColor;
      ctx.fillRect(0, 0, canvas.width, canvas.height);
    }
    ctx.drawImage(canvas, 0, 0);
  });

  ctx.globalAlpha = 1;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  return out;
}
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `ng test lib --watch=false --browsers=ChromeHeadless --include='**/composite-viewport.spec.ts'`
Expected: PASS — 7 specs.

- [ ] **Step 5: Commit**

```bash
git add projects/lib/src/lib/map-framework/runtime/export/composite-viewport.ts projects/lib/src/lib/map-framework/runtime/export/composite-viewport.spec.ts
git commit -m "feat(map-framework): add compositeViewport (viewport-scoped canvas composite)"
```

---

### Task 2: `createExportImage` orchestrator + `MapExportImageOptions` type

**Files:**
- Modify: `projects/lib/src/lib/map-framework/public/types.ts` (add `MapExportImageOptions` only; the `MapContext.exportImage` field is added in Task 3)
- Create: `projects/lib/src/lib/map-framework/runtime/export/export-image.ts`
- Test: `projects/lib/src/lib/map-framework/runtime/export/export-image.spec.ts`

**Interfaces:**
- Consumes: `compositeViewport` (Task 1), `MapExportImageOptions` (added in this task).
- Produces:
  - `type MapExportImageOptions = { size: [number, number]; format?: 'image/png' | 'image/jpeg'; quality?: number; background?: string; fit?: 'currentExtent' | 'currentResolution' }`
  - `function createExportImage(map: OlMap): (options: MapExportImageOptions) => Promise<string>`

- [ ] **Step 1: Add the `MapExportImageOptions` type**

In `projects/lib/src/lib/map-framework/public/types.ts`, insert this block immediately **before** the `MapContext` doc comment (`/** Минимальный контекст, доступный обработчикам взаимодействий. ... */`):

```typescript
/**
 * Опции экспорта текущего вида карты в растр.
 */
export type MapExportImageOptions = {
  /**
   * Целевой пиксельный размер результата [width, height].
   * Это и есть размер итогового изображения; OL рендерит карту под него.
   */
  size: [width: number, height: number];

  /** Формат вывода. По умолчанию 'image/png'. */
  format?: 'image/png' | 'image/jpeg';

  /** Качество JPEG 0..1 (игнорируется для png). По умолчанию 0.92. */
  quality?: number;

  /**
   * Фон, заливается ПОД слоями. Нужен для jpeg (нет альфы) и прозрачных зазоров.
   * По умолчанию: не заливать (прозрачный для png).
   */
  background?: string;

  /**
   * Какую область рендерить:
   *  - 'currentExtent' (по умолчанию): текущий экстент вписывается (`view.fit`)
   *    в целевой размер — соотношение сторон адаптируется под бокс;
   *  - 'currentResolution': сохраняются текущие resolution и center.
   */
  fit?: 'currentExtent' | 'currentResolution';
};
```

- [ ] **Step 2: Write the failing tests**

Create `projects/lib/src/lib/map-framework/runtime/export/export-image.spec.ts`:

```typescript
import Feature from 'ol/Feature';
import { Point } from 'ol/geom';
import Map from 'ol/Map';
import VectorLayer from 'ol/layer/Vector';
import VectorSource from 'ol/source/Vector';
import View from 'ol/View';

import { createExportImage } from './export-image';

type RenderHandler = () => void;

/** Macrotask flush: drains all pending microtasks (queue ordering). */
const tick = () => new Promise<void>((resolve) => setTimeout(resolve));

function createMockMap(initialSize: [number, number] | undefined = [200, 100]) {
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
});
```

- [ ] **Step 3: Run tests to verify they fail**

Run: `ng test lib --watch=false --browsers=ChromeHeadless --include='**/export-image.spec.ts'`
Expected: FAIL — `Cannot find module './export-image'`.

- [ ] **Step 4: Write the implementation**

Create `projects/lib/src/lib/map-framework/runtime/export/export-image.ts`:

```typescript
import type OlMap from 'ol/Map';

import type { MapExportImageOptions } from '../../public/types';
import { compositeViewport } from './composite-viewport';

/**
 * Создаёт функцию `exportImage` для конкретной карты.
 *
 * Параллельные вызовы сериализуются (общий мутируемый `map`): каждый следующий
 * экспорт стартует только после завершения предыдущего. Цикл одного экспорта:
 * snapshot → setSize → fit → ожидание `rendercomplete` → композит → restore.
 *
 * Инвариант: подписка `map.once('rendercomplete')` и последующие
 * `setSize`/`fit`/`render` выполняются синхронно (никаких `await` до подписки),
 * иначе следующий экспорт мог бы поймать `rendercomplete` от restore-рендера
 * предыдущего.
 */
export function createExportImage(
  map: OlMap,
): (options: MapExportImageOptions) => Promise<string> {
  let tail: Promise<unknown> = Promise.resolve();

  const doExport = async (options: MapExportImageOptions): Promise<string> => {
    const view = map.getView();
    const size0 = map.getSize();
    if (!size0) {
      throw new Error('exportImage: map has no size yet (is it added to the DOM?)');
    }
    const resolution0 = view.getResolution();
    const center0 = view.getCenter();
    const extent0 = view.calculateExtent(size0);

    const {
      size,
      format = 'image/png',
      quality = 0.92,
      background,
      fit = 'currentExtent',
    } = options;

    try {
      const rendered = new Promise<void>((resolve) => {
        map.once('rendercomplete', () => resolve());
      });

      map.setSize(size);
      if (fit === 'currentExtent') {
        view.fit(extent0, { size });
      } else {
        if (resolution0 != null) view.setResolution(resolution0);
        if (center0) view.setCenter(center0);
      }
      map.render(); // гарантия кадра даже при size === size0

      await rendered;

      const canvas = compositeViewport(map.getViewport(), size, { background });
      return canvas.toDataURL(format, quality);
    } finally {
      map.setSize(size0);
      if (resolution0 != null) view.setResolution(resolution0);
      if (center0) view.setCenter(center0);
      map.render();
    }
  };

  return (options: MapExportImageOptions): Promise<string> => {
    const run = tail.then(() => doExport(options));
    tail = run.catch(() => {}); // очередь переживает ошибку одного экспорта
    return run;
  };
}
```

- [ ] **Step 5: Run tests to verify they pass**

Run: `ng test lib --watch=false --browsers=ChromeHeadless --include='**/export-image.spec.ts'`
Expected: PASS — 8 specs (incl. the real-map smoke test).

- [ ] **Step 6: Commit**

```bash
git add projects/lib/src/lib/map-framework/public/types.ts projects/lib/src/lib/map-framework/runtime/export/export-image.ts projects/lib/src/lib/map-framework/runtime/export/export-image.spec.ts
git commit -m "feat(map-framework): add createExportImage orchestrator and MapExportImageOptions"
```

---

### Task 3: Expose `MapContext.exportImage`

**Files:**
- Modify: `projects/lib/src/lib/map-framework/public/types.ts` (add `exportImage` to `MapContext`)
- Modify: `projects/lib/src/lib/map-framework/runtime/map-context.ts`
- Test: `projects/lib/src/lib/map-framework/runtime/map-context.spec.ts` (extend)

**Interfaces:**
- Consumes: `createExportImage` (Task 2), `MapExportImageOptions` (Task 2).
- Produces: `MapContext.exportImage: (options: MapExportImageOptions) => Promise<string>` wired in `createMapContext`.

- [ ] **Step 1: Write the failing test**

In `projects/lib/src/lib/map-framework/runtime/map-context.spec.ts`, add this `describe` block inside the top-level `describe('createMapContext', ...)` (e.g. after the `centerOnLayers` block, before its closing `});`):

```typescript
  describe('exportImage', () => {
    it('is exposed as a function on the context', () => {
      const { map } = createMap();
      const ctx = createMapContext(map, {});
      expect(typeof ctx.exportImage).toBe('function');
    });
  });
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `ng test lib --watch=false --browsers=ChromeHeadless --include='**/map-context.spec.ts'`
Expected: FAIL — TypeScript compile error `Property 'exportImage' does not exist on type 'MapContext'`.

- [ ] **Step 3: Add `exportImage` to the type and wire the factory**

In `projects/lib/src/lib/map-framework/public/types.ts`, add the `exportImage` field to the `MapContext` type. Replace:

```typescript
  /** Центрирует карту на указанных слоях (скрытые пропускаются). No-op если нет фич. */
  centerOnLayers: (layerIds: ReadonlyArray<string>, opts?: ViewFitOptions) => void;
};
```

with:

```typescript
  /** Центрирует карту на указанных слоях (скрытые пропускаются). No-op если нет фич. */
  centerOnLayers: (layerIds: ReadonlyArray<string>, opts?: ViewFitOptions) => void;
  /**
   * Снять текущий вид ЭТОЙ карты в растровое изображение целевого размера.
   * Композит ограничен canvas'ами собственного `map.getViewport()`.
   * Внутри: resize → fit → ожидание rendercomplete → композит → restore.
   * Параллельные вызовы сериализуются.
   * @returns Promise<dataURL>
   */
  exportImage: (options: MapExportImageOptions) => Promise<string>;
};
```

Then in `projects/lib/src/lib/map-framework/runtime/map-context.ts`, replace the entire file with:

```typescript
import type OlMap from 'ol/Map';

import type { BatchOptions, MapContext, PopupHostApi, VectorLayerApi, ViewFitOptions } from '../public/types';
import { FlushScheduler } from './scheduler';
import { collectLayersExtent, toOlFitOptions } from './fit-layer.utils';
import { createExportImage } from './export/export-image';

export const createMapContext = (
  map: OlMap,
  layers: Record<string, VectorLayerApi<any, any>>,
  popupHost?: PopupHostApi,
  scheduler: FlushScheduler = new FlushScheduler(),
): MapContext => {
  return {
    map,
    layers,
    popupHost,
    batch: (fn: () => void, options?: BatchOptions) => scheduler.batch(fn, options),
    centerOnAllLayers: (opts?: ViewFitOptions) => {
      const extent = collectLayersExtent(layers);
      if (extent) map.getView().fit(extent, toOlFitOptions(opts, map));
    },
    centerOnLayers: (layerIds: ReadonlyArray<string>, opts?: ViewFitOptions) => {
      const extent = collectLayersExtent(layers, layerIds);
      if (extent) map.getView().fit(extent, toOlFitOptions(opts, map));
    },
    exportImage: createExportImage(map),
  };
};
```

- [ ] **Step 4: Run the full lib suite to verify it passes**

Run: `ng test lib --watch=false --browsers=ChromeHeadless`
Expected: PASS — all lib specs green (the new `exportImage` test plus all pre-existing specs still compile and pass).

- [ ] **Step 5: Commit**

```bash
git add projects/lib/src/lib/map-framework/public/types.ts projects/lib/src/lib/map-framework/runtime/map-context.ts projects/lib/src/lib/map-framework/runtime/map-context.spec.ts
git commit -m "feat(map-framework): expose MapContext.exportImage"
```

---

### Task 4: Demo page `map-export-image`

**Files:**
- Create: `projects/demo/src/app/map-export-image/map-export-image.component.ts`
- Create: `projects/demo/src/app/map-export-image/map-export-image.component.html`
- Create: `projects/demo/src/app/map-export-image/map-export-image.component.scss`
- Modify: `projects/demo/src/app/app.routes.ts`

**Interfaces:**
- Consumes: `MapContext.exportImage` (Task 3), `MapHostComponent`, `DemoHeaderComponent`.
- Produces: a route `map-export-image` (auto-listed by the data-driven `demo-index`).

There is no Jasmine spec for demo components (matches repo convention); the deliverable is verified by building the demo app.

- [ ] **Step 1: Create the component**

Create `projects/demo/src/app/map-export-image/map-export-image.component.ts`:

```typescript
import { Component } from '@angular/core';
import { CommonModule } from '@angular/common';
import { LineString } from 'ol/geom';
import { fromLonLat } from 'ol/proj';
import Stroke from 'ol/style/Stroke';
import Style from 'ol/style/Style';
import type {
  MapContext,
  VectorLayerApi,
  VectorLayerDescriptor,
} from '../../../../lib/src/lib/map-framework';
import { MapHostComponent, MapHostConfig } from '../shared/map-host/map-host.component';
import { DemoHeaderComponent } from '../shared/demo-header/demo-header.component';

type LineModel = { id: string; coordinates: [number, number][] };
type LineStyleOpts = { color: string; width: number };

const ROUTE_COORDINATES: [number, number][] = [
  [27.4745, 53.913],
  [27.506, 53.911],
  [27.535, 53.905],
  [27.5619, 53.9023],
  [27.59, 53.908],
  [27.615, 53.915],
];

@Component({
  selector: 'app-map-export-image',
  standalone: true,
  imports: [CommonModule, MapHostComponent, DemoHeaderComponent],
  templateUrl: './map-export-image.component.html',
  styleUrl: './map-export-image.component.scss',
})
export class MapExportImageComponent {
  exporting = false;
  imageUrl: string | null = null;

  private ctx?: MapContext;

  readonly mapConfig: MapHostConfig<readonly VectorLayerDescriptor<any, any, any, any>[]> = {
    schema: {
      layers: [
        {
          id: 'route',
          zIndex: 1,
          feature: {
            id: (m: LineModel) => m.id,
            geometry: {
              fromModel: (m: LineModel) =>
                new LineString(m.coordinates.map(([lng, lat]) => fromLonLat([lng, lat]))),
              applyGeometryToModel: (prev: LineModel) => prev,
            },
            style: {
              base: (): LineStyleOpts => ({ color: '#2563eb', width: 4 }),
              render: (opts: LineStyleOpts) =>
                new Style({ stroke: new Stroke({ color: opts.color, width: opts.width }) }),
            },
          },
        },
      ],
    },
    view: { centerLonLat: [27.5619, 53.9023], zoom: 12 },
    osm: true,
  };

  onReady(ctx: MapContext): void {
    this.ctx = ctx;
    (ctx.layers['route'] as VectorLayerApi<LineModel, LineString>).setModels([
      { id: 'route', coordinates: ROUTE_COORDINATES },
    ]);
  }

  async exportView(): Promise<void> {
    if (!this.ctx || this.exporting) return;
    this.exporting = true;
    try {
      this.imageUrl = await this.ctx.exportImage({
        size: [800, 600],
        format: 'image/jpeg',
        background: '#ffffff',
      });
    } finally {
      this.exporting = false;
    }
  }
}
```

- [ ] **Step 2: Create the template**

Create `projects/demo/src/app/map-export-image/map-export-image.component.html`:

```html
<section class="map-container">
  <app-demo-header
    title="Экспорт вида карты в картинку"
    component="MapExportImageComponent"
    description="Снимок текущего вида карты в растр (dataURL) заданного размера через ctx.exportImage(); композит ограничен своей картой."
    [features]="['MapContext.exportImage', 'composite scoped к своей карте', 'resize → rendercomplete → restore']"
    [interactions]="['Снять текущий вид карты', 'Скачать снимок']"
  />

  <div class="map-layout">
    <aside class="map-info">
      <div class="map-info__header">
        <h3>Снимок карты</h3>
      </div>

      <div class="control-group">
        <label class="control-label">Экспорт</label>
        <div class="control-buttons">
          <button
            type="button"
            class="btn btn--active"
            [disabled]="exporting"
            (click)="exportView()"
          >
            {{ exporting ? 'Снимаю…' : 'Снять текущий вид' }}
          </button>
        </div>
      </div>

      @if (imageUrl) {
        <div class="control-group">
          <label class="control-label">Результат (800×600)</label>
          <img class="export-preview" [src]="imageUrl" alt="Снимок карты" />
          <a class="btn" [href]="imageUrl" download="map.jpg">Скачать</a>
        </div>
      }

      <div class="map-info__hint">
        <p>Кнопка снимает <strong>текущий вид</strong> карты в JPEG 800×600.</p>
        <p>Композит берёт только canvas'ы этой карты — другие карты на странице в снимок не попадают.</p>
      </div>
    </aside>

    <mff-map-host class="map-canvas" [config]="mapConfig" (ready)="onReady($event)"></mff-map-host>
  </div>
</section>
```

- [ ] **Step 3: Create the styles**

Create `projects/demo/src/app/map-export-image/map-export-image.component.scss`:

```scss
.map-layout {
  display: grid;
  grid-template-columns: minmax(280px, 360px) minmax(0, 1fr);
  gap: 1.5rem;
  align-items: start;
}

.map-info {
  background: #ffffff;
  border-radius: 16px;
  padding: 1.25rem;
  border: 1px solid rgba(15, 23, 42, 0.08);
  box-shadow: 0 10px 30px rgba(15, 23, 42, 0.08);
  display: grid;
  gap: 1rem;
}

.map-info__header {
  display: flex;
  align-items: center;
  justify-content: space-between;
}

.map-info__header h3 {
  margin: 0;
  font-size: 1.05rem;
  color: #111827;
}

.map-info__hint {
  font-size: 0.85rem;
  color: #475569;
  line-height: 1.5;
}

.map-info__hint p {
  margin: 0 0 0.25rem;
}

.control-group {
  display: grid;
  gap: 0.35rem;
}

.control-label {
  font-size: 0.9rem;
  color: #1f2937;
}

.control-buttons {
  display: flex;
  gap: 0.5rem;
}

.btn {
  padding: 0.4rem 0.85rem;
  border-radius: 8px;
  border: 1px solid rgba(15, 23, 42, 0.15);
  background: #ffffff;
  color: #1f2937;
  font-size: 0.85rem;
  font-weight: 600;
  cursor: pointer;
  transition: all 0.15s;
  text-decoration: none;
  display: inline-block;
}

.btn:hover {
  background: #f8fafc;
}

.btn--active {
  background: #2563eb;
  color: #ffffff;
  border-color: #2563eb;
}

.btn--active:hover {
  background: #1d4ed8;
}

.btn[disabled] {
  opacity: 0.6;
  cursor: default;
}

.export-preview {
  width: 100%;
  height: auto;
  display: block;
  border-radius: 8px;
  border: 1px solid rgba(15, 23, 42, 0.15);
  margin-bottom: 0.5rem;
}

.map-canvas {
  min-height: 520px;
  border-radius: 16px;
  overflow: hidden;
  border: 1px solid rgba(15, 23, 42, 0.12);
}

@media (max-width: 960px) {
  .map-layout {
    grid-template-columns: 1fr;
  }

  .map-canvas {
    min-height: 420px;
  }
}
```

- [ ] **Step 4: Register the route**

In `projects/demo/src/app/app.routes.ts`, add this route object to the `routes` array, immediately before the closing `];` (after the `map-line-start-finish` entry):

```typescript
  {
    path: 'map-export-image',
    data: {
      title: 'Экспорт вида карты в картинку',
      component: 'MapExportImageComponent',
      description: 'Снимок текущего вида карты в растр (dataURL) заданного размера: композит ограничен своей картой.',
    },
    loadComponent: () =>
      import('./map-export-image/map-export-image.component').then(
        (m) => m.MapExportImageComponent,
      ),
  },
```

- [ ] **Step 5: Build the demo to verify it compiles**

Run: `ng build demo --configuration development`
Expected: build succeeds with no TypeScript/template errors; output written to `dist/demo`.

- [ ] **Step 6: Commit**

```bash
git add projects/demo/src/app/map-export-image projects/demo/src/app/app.routes.ts
git commit -m "feat(demo): add map-export-image demo"
```

---

### Task 5: Changelog & docs

**Files:**
- Create: `docs/changelog/map-export-image.md`
- Create: `changelog/19.6.12.md`
- Modify: `changelog/README.md`

**Interfaces:**
- Consumes: nothing.
- Produces: changelog entries. (Version `19.6.12` follows the repo's observed increment — the previous feature `startFinish` shipped as `19.6.11`. If the maintainer uses a different scheme, adjust the version number before release.)

`package.json` `version` stays `0.0.0` (it is not the source of the published version in this repo — do not touch it).

- [ ] **Step 1: Create the feature changelog narrative**

Create `docs/changelog/map-export-image.md`:

```markdown
# Map export: снимок вида карты в растр (`exportImage`)

## Что нового

В `MapContext` добавлен метод **`exportImage`** — снимок текущего вида карты в
растровое изображение (dataURL) заданного пиксельного размера. Типичный сценарий —
вставить карту как `<img>` в печатный документ (A4) рядом с таблицей и графиком.

Раньше это собиралось вручную поверх библиотеки и было хрупким: выборка canvas'ов
шла по всему документу (`document.querySelectorAll('.ol-layer canvas')`) и в снимок
попадали canvas'ы других карт на странице; потребитель сам управлял асинхронным
циклом resize → `rendercomplete` → restore. Теперь это одна операция самой карты:
композит ограничен canvas'ами собственного `map.getViewport()`, а весь async-цикл
инкапсулирован.

## API

### Новый тип

```typescript
type MapExportImageOptions = {
  /** Целевой пиксельный размер результата [width, height] (= размер изображения). */
  size: [width: number, height: number];
  /** Формат вывода. По умолчанию 'image/png'. */
  format?: 'image/png' | 'image/jpeg';
  /** Качество JPEG 0..1 (только jpeg). По умолчанию 0.92. */
  quality?: number;
  /** Фон под слоями (для jpeg / прозрачных зазоров). По умолчанию: прозрачный. */
  background?: string;
  /**
   * 'currentExtent' (по умолчанию): текущий экстент вписывается в целевой размер;
   * 'currentResolution': сохраняются текущие resolution и center.
   */
  fit?: 'currentExtent' | 'currentResolution';
};
```

### Метод на `MapContext`

```typescript
exportImage: (options: MapExportImageOptions) => Promise<string>; // dataURL
```

### Использование

```typescript
onReady(ctx: MapContext) {
  this.ctx = ctx;
}

async capture(): Promise<string> {
  return this.ctx.exportImage({
    size: [1122, 1033],     // печатный бокс под A4 (px)
    format: 'image/jpeg',
    background: '#ffffff',
  });
}
// → результат кладётся прямо в <img src> печатного документа.
```

## Поведение

- **Размер результата = `size`** на любой машине (детерминированно, под фиксированный
  DPI печатного бокса). На retina внутренний backing рендерится плотнее и чётко
  ужимается в `size` — резкость не теряется.
- **Composite scoped к своей карте:** берутся только canvas'ы `map.getViewport()`.
- **Инкапсулированный async-цикл:** resize → `view.fit` (для `currentExtent`) →
  ожидание `rendercomplete` → композит → восстановление size/resolution/center.
- **Per-canvas `transform`/`opacity`** учитываются (по образцу официального примера
  экспорта OpenLayers) — точный композит на сдвинутом/повёрнутом виде.
- **Сериализация:** параллельные вызовы выполняются по очереди.

## Вне объёма

A4-макет, `window.print()`, генерация PDF, снимок графиков, захват HTML-оверлеев/
попапов/контролов, векторный/SVG-экспорт — на стороне потребителя.

## Демо

Рабочий пример — демо **map-export-image**
(`projects/demo/src/app/map-export-image/`): кнопка «Снять текущий вид» снимает карту
в JPEG 800×600 и показывает результат в `<img>` со ссылкой «Скачать».
```

- [ ] **Step 2: Create the per-version changelog file**

Create `changelog/19.6.12.md`:

```markdown
# [19.6.12] — 2026-06-29

Формат основан на [Keep a Changelog](https://keepachangelog.com/ru/1.1.0/).

## Добавлено

- **map-framework / MapContext.** Новый метод **`exportImage(options)`** — снимок
  текущего вида карты в растровое изображение (dataURL) целевого пиксельного размера.
  - Композит ограничен canvas'ами собственного `map.getViewport()` — canvas'ы других
    карт на странице в снимок не попадают.
  - Инкапсулирует асинхронный цикл resize → `view.fit` → ожидание `rendercomplete` →
    композит → восстановление размера/разрешения/центра; учитывает per-canvas
    `transform`/`opacity` слоёв.
  - Размер результата равен `options.size` (детерминированно). Опции: `format`
    (`image/png` | `image/jpeg`), `quality`, `background`, `fit` (`currentExtent` |
    `currentResolution`). Параллельные вызовы сериализуются.
  - Новый тип **`MapExportImageOptions`** в публичном API.
- **Демо.** Новое демо **`map-export-image`** — снимок текущего вида в JPEG 800×600 с
  предпросмотром и скачиванием.
```

- [ ] **Step 3: Update the changelog index**

In `changelog/README.md`, replace:

```markdown
## [19.6.11] — 2026-06-25

### Добавлено

- **LineDecorations:** новая декорация `startFinish` — маркеры старта/финиша в концах
  `LineString` (готовые OL `Style`, обработка вырожденной/замкнутой линии через
  `collapsed`, поддержка `MultiLineString`). Менеджер `StartFinishDecorationManager`,
  демо `map-line-start-finish`.

[19.6.11]: ./19.6.11.md
```

with:

```markdown
## [19.6.12] — 2026-06-29

### Добавлено

- **MapContext:** новый метод `exportImage(options)` — снимок текущего вида карты в
  растр (dataURL) целевого размера; композит ограничен своей картой
  (`map.getViewport()`), асинхронный цикл resize → `rendercomplete` → restore
  инкапсулирован, параллельные вызовы сериализуются. Новый тип
  `MapExportImageOptions`, демо `map-export-image`.

## [19.6.11] — 2026-06-25

### Добавлено

- **LineDecorations:** новая декорация `startFinish` — маркеры старта/финиша в концах
  `LineString` (готовые OL `Style`, обработка вырожденной/замкнутой линии через
  `collapsed`, поддержка `MultiLineString`). Менеджер `StartFinishDecorationManager`,
  демо `map-line-start-finish`.

[19.6.12]: ./19.6.12.md
[19.6.11]: ./19.6.11.md
```

- [ ] **Step 4: Commit**

```bash
git add docs/changelog/map-export-image.md changelog/19.6.12.md changelog/README.md
git commit -m "docs(changelog): document map-export-image (exportImage)"
```

---

## Self-Review

**1. Spec coverage:**
- API type `MapExportImageOptions` + `MapContext.exportImage` → Tasks 2 & 3. ✓
- Output = exactly `size` → composite sizes to `size` (Task 1); orchestrator passes `size` (Task 2); tests assert dimensions. ✓
- Composite scoped to `map.getViewport()` → Task 1 (`compositeViewport(viewport, …)`), headline scoping test. ✓
- Async cycle resize→fit→rendercomplete→composite→restore → Task 2 `doExport`. ✓
- Serialization → Task 2 queue + serialization test. ✓
- Per-canvas transform/opacity → Task 1 impl + tests. ✓
- Error handling: restore in `finally`, forced render, `size0===undefined` reject → Task 2 impl + tests. ✓
- Type export via `index.ts` (no `public-api.ts` change) → not modified anywhere; constraint stated. ✓
- Tests: pure composite (render-free), orchestrator (mock map), 1 real-map smoke → Tasks 1 & 2. ✓
- Demo `map-export-image` (data-driven route) → Task 4. ✓
- Changelog → Task 5. ✓
- `ResizeObserver` self-heal / overlays excluded / empty map → behavioral consequences of the impl (empty map covered by Task 1 "no layers" test; overlays excluded because only `.ol-layer canvas` is queried; ResizeObserver is documented in the spec, no code needed). ✓

**2. Placeholder scan:** No `TBD`/`TODO`/"similar to"/"add error handling" — all steps contain concrete code/commands. ✓

**3. Type consistency:** `compositeViewport(viewport, size, opts)` and `CompositeOptions` consistent across Tasks 1–2. `createExportImage(map): (options: MapExportImageOptions) => Promise<string>` consistent across Tasks 2–3. `MapExportImageOptions` fields identical in types.ts, orchestrator destructuring, changelog, and demo usage. `ctx.layers['route']` uses bracket access (strict `noPropertyAccessFromIndexSignature`). ✓
