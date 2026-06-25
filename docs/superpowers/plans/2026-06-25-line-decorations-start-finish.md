# startFinish Line Decoration — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add a first-class `startFinish` line decoration that renders start/finish markers at a LineString's endpoints, with a single collapsed marker for degenerate/closed-loop lines.

**Architecture:** A new `StartFinishDecorationManager` (mirroring `BufferDecorationManager`) owns an internal `VectorLayer<Point>`, regenerates two point features (or one collapsed point) per parent feature on geometry/visibility/zoom changes, and is wired into `LayerManager`. The decoration is configured with ready-made OpenLayers `Style` objects supplied by the caller (asset-agnostic, like `buffer.style`).

**Tech Stack:** Angular 19, TypeScript 5.7, OpenLayers 6.5.0, `@types/ol` 6.4.2, Karma + Jasmine (`ng test`), ng-packagr (`ng build`).

## Global Constraints

- **OpenLayers version:** `ol` `6.5.0`, `@types/ol` `^6.4.2` — do not import APIs newer than 6.5.
- **Asset-agnostic library:** NO icons, colors, image `src`, or shapes in `projects/lib/**`. The library only computes geometry and applies caller-supplied `Style | Style[]`. Concrete icons live only in the demo.
- **Additive / non-breaking:** new optional field `startFinish` on `LineDecorations`. Existing `arrows` / `buffer` behavior must not change.
- **Naming conventions:** config type `XxxDecoration`; manager class `XxxDecorationManager` in `runtime/decorations/xxx-decoration-manager.ts`; internal layer id `__decoration_<name>`; internal feature ids `__<name>_<role>_<i>`.
- **Test command:** `npm test -- --watch=false` (Karma single run; append `--browsers=ChromeHeadless` for headless). There is no per-file filter — run the full suite and read the relevant `describe` block. Tip: temporarily use Jasmine `fdescribe`/`fit` to focus while developing, and remove before committing.
- **Lib build / typecheck:** `npm run build` (builds the library via ng-packagr). **Demo build:** `npm run build:demo`.
- **Changelog language:** Russian, Keep-a-Changelog-ish format matching `docs/changelog/line-decorations-buffer.md`.

---

### Task 1: Public type `StartFinishDecoration`

Add the new decoration config type and wire it into `LineDecorations`. This locks the public contract consumed by Tasks 2–4. (Type-only change — verified by the library compiling and emitting types.)

**Files:**
- Modify: `projects/lib/src/lib/map-framework/public/types.ts` (the `ArrowDecoration` / `BufferDecoration` / `LineDecorations` block, around lines 517–565)

**Interfaces:**
- Produces:
  - `export type StartFinishDecoration = { start?: Style | Style[]; finish?: Style | Style[]; collapsed?: Style | Style[]; }`
  - `LineDecorations` gains optional field `startFinish?: StartFinishDecoration`
- Consumes: `Style` type — already imported in `types.ts` (`import type Style from 'ol/style/Style'`). Verify the import exists; if not, add it.

- [ ] **Step 1: Add the `StartFinishDecoration` type**

In `projects/lib/src/lib/map-framework/public/types.ts`, immediately after the `BufferDecoration` type definition and before `LineDecorations`, insert:

```typescript
/**
 * Маркеры в концах LineString. Все поля опциональны.
 * Стили — готовые OL Style (как buffer.style); иконку (new Icon({ src }))
 * собирает вызывающая сторона — библиотека остаётся asset-agnostic.
 */
export type StartFinishDecoration = {
  /** Маркер в первой точке линии (geometry.getFirstCoordinate()). */
  start?: Style | Style[];
  /** Маркер в последней точке линии (geometry.getLastCoordinate()). */
  finish?: Style | Style[];
  /**
   * Одиночный маркер, когда линия вырождена в точку (first == last):
   * рисуется ОДИН раз вместо наложения start + finish.
   * Если не задан — используется `start`, иначе `finish`.
   */
  collapsed?: Style | Style[];
};
```

- [ ] **Step 2: Add the `startFinish` field to `LineDecorations`**

Replace the `LineDecorations` type with:

```typescript
/**
 * Декоративные элементы вдоль LineString-геометрий.
 */
export type LineDecorations = {
  arrows?: ArrowDecoration;
  buffer?: BufferDecoration;
  startFinish?: StartFinishDecoration;
};
```

- [ ] **Step 3: Verify the `Style` import exists at the top of `types.ts`**

Confirm this line is present near the other `ol` type imports (it is used by `BufferDecoration` already, so it should exist):

```typescript
import type Style from 'ol/style/Style';
```

If missing, add it.

- [ ] **Step 4: Build the library to verify it compiles and exports the type**

Run: `npm run build`
Expected: build succeeds; ng-packagr emits without TypeScript errors. (The new exported type appears in the generated `.d.ts` public API.)

- [ ] **Step 5: Commit**

```bash
git add projects/lib/src/lib/map-framework/public/types.ts
git commit -m "feat(map-framework): add StartFinishDecoration type to LineDecorations"
```

---

### Task 2: `StartFinishDecorationManager`

The core unit: an internal `VectorLayer<Point>` that mirrors `BufferDecorationManager`'s lifecycle and renders start/finish (or collapsed) point markers per parent feature.

**Files:**
- Create: `projects/lib/src/lib/map-framework/runtime/decorations/start-finish-decoration-manager.ts`
- Test: `projects/lib/src/lib/map-framework/runtime/decorations/start-finish-decoration-manager.spec.ts`

**Interfaces:**
- Consumes:
  - `StartFinishDecoration` from `../../public/types` (Task 1)
  - `Unsubscribe`, `VectorLayerApi` from `../../public/types`
  - `createMapContext` from `../map-context`, `PlainVectorLayer` from `../plain-layer` (test only)
- Produces:
  - `export type StartFinishDecorationManagerOptions = { map: OlMap; parentLayer: VectorLayer; parentApi: VectorLayerApi<any, any>; config: StartFinishDecoration; }`
  - `export class StartFinishDecorationManager` with constructor `(options: StartFinishDecorationManagerOptions)` and method `dispose(): void`
  - Internal layer id: `'__decoration_start_finish'`, zIndex `parentLayer.getZIndex() + 3`
  - Internal feature ids: `__startfinish_start_<i>`, `__startfinish_finish_<i>`, `__startfinish_collapsed_<i>`

- [ ] **Step 1: Write the failing test file**

Create `projects/lib/src/lib/map-framework/runtime/decorations/start-finish-decoration-manager.spec.ts`:

```typescript
import Feature from 'ol/Feature';
import { LineString, MultiLineString, Point } from 'ol/geom';
import Map from 'ol/Map';
import View from 'ol/View';
import VectorLayer from 'ol/layer/Vector';
import VectorSource from 'ol/source/Vector';
import Style from 'ol/style/Style';
import CircleStyle from 'ol/style/Circle';
import Fill from 'ol/style/Fill';

import type { VectorLayerDescriptor } from '../../public/types';
import { createMapContext } from '../map-context';
import { PlainVectorLayer } from '../plain-layer';
import { StartFinishDecorationManager } from './start-finish-decoration-manager';

type LineModel = { id: string; coords: number[][] };

const createTestSetup = () => {
  const map = new Map({
    target: document.createElement('div'),
    view: new View({ center: [0, 0], zoom: 10, resolution: 10 }),
    layers: [],
  });

  const source = new VectorSource<LineString>();
  const parentLayer = new VectorLayer({ source, zIndex: 5 });
  map.addLayer(parentLayer);

  const descriptor: VectorLayerDescriptor<LineModel, LineString, { w: number }> = {
    id: 'lines',
    zIndex: 5,
    feature: {
      id: (m) => m.id,
      geometry: {
        fromModel: (m) => new LineString(m.coords),
        applyGeometryToModel: (prev) => prev,
      },
      style: {
        base: () => ({ w: 1 }),
        render: () => new Style(),
      },
    },
  };

  const ctx = createMapContext(map, {});
  const api = new PlainVectorLayer({ descriptor, layer: parentLayer, source, ctx, scheduleInvalidate: () => {} });

  return { map, parentLayer, source, api, ctx };
};

const markerStyle = (color: string) =>
  new Style({ image: new CircleStyle({ radius: 4, fill: new Fill({ color }) }) });

const sfLayer = (map: Map) =>
  map.getLayers().getArray().find((l) => l.get('id') === '__decoration_start_finish') as VectorLayer;

const sfFeatures = (map: Map) =>
  (sfLayer(map).getSource() as VectorSource<Point>).getFeatures();

describe('StartFinishDecorationManager', () => {
  let callbacks: FrameRequestCallback[];

  beforeEach(() => {
    callbacks = [];
    spyOn(window, 'requestAnimationFrame').and.callFake((cb) => {
      callbacks.push(cb);
      return callbacks.length;
    });
    spyOn(window, 'cancelAnimationFrame').and.stub();
  });

  const flushRAF = () => {
    while (callbacks.length > 0) {
      callbacks.shift()!(0);
    }
  };

  it('creates an internal layer with id and zIndex = parent + 3', () => {
    const { map, parentLayer, api } = createTestSetup();
    const initialLayerCount = map.getLayers().getLength();

    const manager = new StartFinishDecorationManager({
      map, parentLayer, parentApi: api,
      config: { start: markerStyle('green'), finish: markerStyle('red') },
    });

    expect(map.getLayers().getLength()).toBe(initialLayerCount + 1);
    expect(sfLayer(map).getZIndex()).toBe(8); // parent 5 + 3

    manager.dispose();
  });

  it('renders start and finish markers at first/last coordinates', () => {
    const { map, parentLayer, api } = createTestSetup();
    const start = markerStyle('green');
    const finish = markerStyle('red');
    const manager = new StartFinishDecorationManager({
      map, parentLayer, parentApi: api, config: { start, finish },
    });

    api.setModels([{ id: 'l1', coords: [[0, 0], [100, 0], [200, 0]] }]);
    flushRAF();

    const feats = sfFeatures(map);
    expect(feats.length).toBe(2);

    const startF = feats.find((f) => f.getId() === '__startfinish_start_0')!;
    const finishF = feats.find((f) => f.getId() === '__startfinish_finish_0')!;
    expect((startF.getGeometry() as Point).getCoordinates()).toEqual([0, 0]);
    expect((finishF.getGeometry() as Point).getCoordinates()).toEqual([200, 0]);
    expect((startF.getStyle() as Style[])[0]).toBe(start);
    expect((finishF.getStyle() as Style[])[0]).toBe(finish);

    manager.dispose();
  });

  it('renders only start when finish is not configured', () => {
    const { map, parentLayer, api } = createTestSetup();
    const manager = new StartFinishDecorationManager({
      map, parentLayer, parentApi: api, config: { start: markerStyle('green') },
    });

    api.setModels([{ id: 'l1', coords: [[0, 0], [200, 0]] }]);
    flushRAF();

    const feats = sfFeatures(map);
    expect(feats.length).toBe(1);
    expect(feats[0].getId()).toBe('__startfinish_start_0');

    manager.dispose();
  });

  it('renders only finish when start is not configured', () => {
    const { map, parentLayer, api } = createTestSetup();
    const manager = new StartFinishDecorationManager({
      map, parentLayer, parentApi: api, config: { finish: markerStyle('red') },
    });

    api.setModels([{ id: 'l1', coords: [[0, 0], [200, 0]] }]);
    flushRAF();

    const feats = sfFeatures(map);
    expect(feats.length).toBe(1);
    expect(feats[0].getId()).toBe('__startfinish_finish_0');

    manager.dispose();
  });

  it('renders a single collapsed marker (collapsed style) when first == last', () => {
    const { map, parentLayer, api } = createTestSetup();
    const collapsed = markerStyle('blue');
    const manager = new StartFinishDecorationManager({
      map, parentLayer, parentApi: api,
      config: { start: markerStyle('green'), finish: markerStyle('red'), collapsed },
    });

    api.setModels([{ id: 'l1', coords: [[0, 0], [10, 0], [0, 0]] }]);
    flushRAF();

    const feats = sfFeatures(map);
    expect(feats.length).toBe(1);
    expect(feats[0].getId()).toBe('__startfinish_collapsed_0');
    expect((feats[0].getGeometry() as Point).getCoordinates()).toEqual([0, 0]);
    expect((feats[0].getStyle() as Style[])[0]).toBe(collapsed);

    manager.dispose();
  });

  it('falls back to start style for collapsed when collapsed is unset', () => {
    const { map, parentLayer, api } = createTestSetup();
    const start = markerStyle('green');
    const manager = new StartFinishDecorationManager({
      map, parentLayer, parentApi: api, config: { start, finish: markerStyle('red') },
    });

    api.setModels([{ id: 'l1', coords: [[0, 0], [10, 0], [0, 0]] }]);
    flushRAF();

    const feats = sfFeatures(map);
    expect(feats.length).toBe(1);
    expect((feats[0].getStyle() as Style[])[0]).toBe(start);

    manager.dispose();
  });

  it('falls back to finish style for collapsed when only finish is set', () => {
    const { map, parentLayer, api } = createTestSetup();
    const finish = markerStyle('red');
    const manager = new StartFinishDecorationManager({
      map, parentLayer, parentApi: api, config: { finish },
    });

    api.setModels([{ id: 'l1', coords: [[0, 0], [10, 0], [0, 0]] }]);
    flushRAF();

    const feats = sfFeatures(map);
    expect(feats.length).toBe(1);
    expect((feats[0].getStyle() as Style[])[0]).toBe(finish);

    manager.dispose();
  });

  it('treats a closed loop (last coord == first coord) as collapsed', () => {
    const { map, parentLayer, api } = createTestSetup();
    const manager = new StartFinishDecorationManager({
      map, parentLayer, parentApi: api,
      config: { start: markerStyle('green'), finish: markerStyle('red') },
    });

    // closed ring
    api.setModels([{ id: 'loop', coords: [[0, 0], [100, 0], [100, 100], [0, 0]] }]);
    flushRAF();

    expect(sfFeatures(map).length).toBe(1);

    manager.dispose();
  });

  it('uses whole-geometry first/last for MultiLineString (one start + one finish)', () => {
    const { map } = createTestSetup();
    const ctx = createMapContext(map, {});

    const multiDescriptor: VectorLayerDescriptor<LineModel, MultiLineString, { w: number }> = {
      id: 'multi',
      zIndex: 5,
      feature: {
        id: (m) => m.id,
        geometry: {
          fromModel: (m) => new MultiLineString([m.coords, m.coords.map((c) => [c[0] + 500, c[1]])]),
          applyGeometryToModel: (prev) => prev,
        },
        style: { base: () => ({ w: 1 }), render: () => new Style() },
      },
    };

    const multiSource = new VectorSource<MultiLineString>();
    const multiParent = new VectorLayer({ source: multiSource, zIndex: 5 });
    map.addLayer(multiParent);
    const multiApi = new PlainVectorLayer({
      descriptor: multiDescriptor as any,
      layer: multiParent,
      source: multiSource as any,
      ctx,
      scheduleInvalidate: () => {},
    });

    const manager = new StartFinishDecorationManager({
      map, parentLayer: multiParent, parentApi: multiApi,
      config: { start: markerStyle('green'), finish: markerStyle('red') },
    });

    // sub-line A: [[0,0],[200,0]]; sub-line B: [[500,0],[700,0]]
    multiApi.setModels([{ id: 'ml1', coords: [[0, 0], [200, 0]] }]);
    flushRAF();

    const sf = map.getLayers().getArray().find((l) => l.get('id') === '__decoration_start_finish') as VectorLayer;
    const feats = (sf.getSource() as VectorSource<Point>).getFeatures();
    expect(feats.length).toBe(2);
    const startF = feats.find((f) => f.getId() === '__startfinish_start_0')!;
    const finishF = feats.find((f) => f.getId() === '__startfinish_finish_0')!;
    expect((startF.getGeometry() as Point).getCoordinates()).toEqual([0, 0]);    // first of first sub-line
    expect((finishF.getGeometry() as Point).getCoordinates()).toEqual([700, 0]); // last of last sub-line

    manager.dispose();
  });

  it('ignores non-line geometries', () => {
    const { map, parentLayer, source, api } = createTestSetup();
    const manager = new StartFinishDecorationManager({
      map, parentLayer, parentApi: api,
      config: { start: markerStyle('green'), finish: markerStyle('red') },
    });

    // Inject a Point feature directly into the parent source, then trigger a rebuild.
    source.addFeature(new Feature(new Point([0, 0])) as any);
    map.dispatchEvent('moveend');
    flushRAF();

    expect(sfFeatures(map).length).toBe(0);

    manager.dispose();
  });

  it('renders markers for each parent feature with unique ids', () => {
    const { map, parentLayer, api } = createTestSetup();
    const manager = new StartFinishDecorationManager({
      map, parentLayer, parentApi: api,
      config: { start: markerStyle('green'), finish: markerStyle('red') },
    });

    api.setModels([
      { id: 'l1', coords: [[0, 0], [100, 0]] },
      { id: 'l2', coords: [[0, 50], [100, 50]] },
    ]);
    flushRAF();

    const ids = sfFeatures(map).map((f) => f.getId()).sort();
    expect(ids).toEqual([
      '__startfinish_finish_0',
      '__startfinish_finish_1',
      '__startfinish_start_0',
      '__startfinish_start_1',
    ]);

    manager.dispose();
  });

  it('clears markers when parent has no features', () => {
    const { map, parentLayer, api } = createTestSetup();
    const manager = new StartFinishDecorationManager({
      map, parentLayer, parentApi: api,
      config: { start: markerStyle('green'), finish: markerStyle('red') },
    });

    api.setModels([{ id: 'l1', coords: [[0, 0], [200, 0]] }]);
    flushRAF();
    expect(sfFeatures(map).length).toBe(2);

    api.clear();
    flushRAF();
    expect(sfFeatures(map).length).toBe(0);

    manager.dispose();
  });

  it('syncs visibility with parent layer', () => {
    const { map, parentLayer, api } = createTestSetup();
    const manager = new StartFinishDecorationManager({
      map, parentLayer, parentApi: api,
      config: { start: markerStyle('green'), finish: markerStyle('red') },
    });

    api.setModels([{ id: 'l1', coords: [[0, 0], [200, 0]] }]);
    flushRAF();

    parentLayer.setVisible(false);
    expect(sfLayer(map).getVisible()).toBe(false);

    parentLayer.setVisible(true);
    expect(sfLayer(map).getVisible()).toBe(true);

    manager.dispose();
  });

  it('removes internal layer on dispose', () => {
    const { map, parentLayer, api } = createTestSetup();
    const manager = new StartFinishDecorationManager({
      map, parentLayer, parentApi: api,
      config: { start: markerStyle('green') },
    });

    const layerCount = map.getLayers().getLength();
    manager.dispose();
    expect(map.getLayers().getLength()).toBe(layerCount - 1);
  });
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `npm test -- --watch=false`
Expected: FAIL — `StartFinishDecorationManager` cannot be imported (module `./start-finish-decoration-manager` does not exist), so the spec fails to compile.

- [ ] **Step 3: Implement the manager**

Create `projects/lib/src/lib/map-framework/runtime/decorations/start-finish-decoration-manager.ts`:

```typescript
import Feature from 'ol/Feature';
import { LineString, MultiLineString, Point } from 'ol/geom';
import type Geometry from 'ol/geom/Geometry';
import VectorLayer from 'ol/layer/Vector';
import VectorSource from 'ol/source/Vector';
import type OlMap from 'ol/Map';
import type Style from 'ol/style/Style';
import type { EventsKey } from 'ol/events';
import { unByKey } from 'ol/Observable';

import type { StartFinishDecoration, Unsubscribe, VectorLayerApi } from '../../public/types';

/** Creates a point Feature at `coord` with the given style and id. */
function makePoint(coord: number[], style: Style | Style[], id: string): Feature<Point> {
  const f = new Feature<Point>({ geometry: new Point(coord) });
  f.setId(id);
  f.setStyle(Array.isArray(style) ? style : [style]);
  return f;
}

export type StartFinishDecorationManagerOptions = {
  map: OlMap;
  parentLayer: VectorLayer;
  parentApi: VectorLayerApi<any, any>;
  config: StartFinishDecoration;
};

export class StartFinishDecorationManager {
  private readonly source = new VectorSource<Point>();
  private readonly layer: VectorLayer;
  private readonly config: StartFinishDecoration;
  private readonly map: OlMap;
  private readonly parentLayer: VectorLayer;
  private readonly parentApi: VectorLayerApi<any, any>;
  private readonly moveEndKey: EventsKey;
  private readonly visibilityKey: EventsKey;
  private readonly unsubCollection: Unsubscribe;
  private readonly unsubChanges: Unsubscribe | undefined;
  private rafId: number | null = null;

  constructor(options: StartFinishDecorationManagerOptions) {
    this.config = options.config;
    this.map = options.map;
    this.parentLayer = options.parentLayer;
    this.parentApi = options.parentApi;

    const parentZ = this.parentLayer.getZIndex() ?? 0;
    this.layer = new VectorLayer({
      source: this.source,
      zIndex: parentZ + 3,
    });
    this.layer.set('id', '__decoration_start_finish');
    this.map.addLayer(this.layer);

    this.syncVisibility();
    this.syncOpacity();

    this.visibilityKey = this.parentLayer.on('change:visible', () => {
      this.syncVisibility();
      if (this.parentLayer.getVisible()) {
        this.scheduleUpdate();
      }
    });
    this.moveEndKey = this.map.on('moveend', () => this.scheduleUpdate());

    this.unsubCollection = this.parentApi.onModelsCollectionChanged(() => this.scheduleUpdate());
    this.unsubChanges = this.parentApi.onModelsChanged?.(() => this.scheduleUpdate());
  }

  private scheduleUpdate(): void {
    if (this.rafId !== null) return;
    this.rafId = requestAnimationFrame(() => {
      this.rafId = null;
      this.rebuild();
    });
  }

  private rebuild(): void {
    this.syncVisibility();
    this.syncOpacity();

    if (!this.parentLayer.getVisible()) {
      this.source.clear();
      return;
    }

    const parentSource = this.parentLayer.getSource() as VectorSource<Geometry> | null;
    if (!parentSource) {
      this.source.clear();
      return;
    }

    const { start, finish, collapsed } = this.config;
    const features: Feature<Point>[] = [];

    parentSource.getFeatures().forEach((feature, i) => {
      const geom = feature.getGeometry();
      if (!geom) return;
      if (!(geom instanceof LineString) && !(geom instanceof MultiLineString)) return;

      const first = geom.getFirstCoordinate();
      const last = geom.getLastCoordinate();
      if (!first || !last || first.length < 2 || last.length < 2) return;

      const isCollapsed = first[0] === last[0] && first[1] === last[1];
      if (isCollapsed) {
        const style = collapsed ?? start ?? finish;
        if (style) features.push(makePoint(first, style, `__startfinish_collapsed_${i}`));
        return;
      }

      if (start) features.push(makePoint(first, start, `__startfinish_start_${i}`));
      if (finish) features.push(makePoint(last, finish, `__startfinish_finish_${i}`));
    });

    this.source.clear();
    if (features.length > 0) {
      this.source.addFeatures(features);
    }
  }

  private syncVisibility(): void {
    this.layer.setVisible(this.parentLayer.getVisible());
  }

  private syncOpacity(): void {
    this.layer.setOpacity(this.parentLayer.getOpacity());
  }

  dispose(): void {
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    unByKey(this.moveEndKey);
    unByKey(this.visibilityKey);
    this.unsubCollection();
    this.unsubChanges?.();
    this.map.removeLayer(this.layer);
  }
}
```

- [ ] **Step 4: Run the test to verify it passes**

Run: `npm test -- --watch=false`
Expected: PASS — all `StartFinishDecorationManager` specs green (13 specs). Existing arrow/buffer/layer-manager specs remain green.

- [ ] **Step 5: Commit**

```bash
git add projects/lib/src/lib/map-framework/runtime/decorations/start-finish-decoration-manager.ts projects/lib/src/lib/map-framework/runtime/decorations/start-finish-decoration-manager.spec.ts
git commit -m "feat(map-framework): add StartFinishDecorationManager"
```

---

### Task 3: Wire `startFinish` into `LayerManager`

Construct the manager when the descriptor configures `startFinish`, skipping it when the config is empty.

**Files:**
- Modify: `projects/lib/src/lib/map-framework/runtime/layer-manager.ts` (import line ~19; `decorationManagers` field ~28; after the `arrows` block ~99)
- Test: `projects/lib/src/lib/map-framework/runtime/layer-manager.spec.ts` (append two `it` blocks)

**Interfaces:**
- Consumes: `StartFinishDecorationManager` + `StartFinishDecorationManagerOptions` from `./decorations/start-finish-decoration-manager` (Task 2); `LineDecorations.startFinish` (Task 1).
- Produces: no new public API — adds an internal `__decoration_start_finish` layer at parent zIndex + 3 when configured.

- [ ] **Step 1: Write the failing tests**

In `projects/lib/src/lib/map-framework/runtime/layer-manager.spec.ts`, add these two specs inside the `describe('LayerManager', ...)` block (after the existing `it('creates both buffer and arrow ...')`):

```typescript
  it('creates start-finish decoration layer when descriptor has decorations.startFinish', () => {
    const callbacks: FrameRequestCallback[] = [];
    spyOn(window, 'requestAnimationFrame').and.callFake((cb) => {
      callbacks.push(cb);
      return callbacks.length;
    });
    spyOn(window, 'cancelAnimationFrame').and.stub();

    const schema: MapSchema<readonly VectorLayerDescriptor<any, any, any, any>[]> = {
      layers: [
        {
          id: 'route',
          zIndex: 1,
          feature: {
            id: (model: { id: string; coords: number[][] }) => model.id,
            geometry: {
              fromModel: (model: { coords: number[][] }) => new LineString(model.coords),
              applyGeometryToModel: (prev: any) => prev,
            },
            style: { base: () => ({ w: 1 }), render: () => new Style() },
            decorations: {
              startFinish: { start: new Style(), finish: new Style() },
            },
          },
        },
      ],
    };

    const map = createMap();
    const initialLayers = map.getLayers().getLength();
    const manager = LayerManager.create(map, schema);

    // 1 user layer + 1 start-finish decoration layer
    expect(map.getLayers().getLength()).toBe(initialLayers + 2);

    const sf = map.getLayers().getArray().find((l) => l.get('id') === '__decoration_start_finish');
    expect(sf).toBeDefined();
    expect(sf!.getZIndex()).toBe(4); // parentZIndex(1) + 3 (no buffer → parent not bumped)

    manager.getApi('route')!.setModels([{ id: 'r1', coords: [[0, 0], [200, 0]] }]);
    while (callbacks.length > 0) {
      callbacks.shift()!(0);
    }

    manager.dispose();
    expect(map.getLayers().getLength()).toBe(initialLayers);
  });

  it('does not create start-finish layer when startFinish config is empty', () => {
    const schema: MapSchema<readonly VectorLayerDescriptor<any, any, any, any>[]> = {
      layers: [
        {
          id: 'route',
          zIndex: 1,
          feature: {
            id: (model: { id: string; coords: number[][] }) => model.id,
            geometry: {
              fromModel: (model: { coords: number[][] }) => new LineString(model.coords),
              applyGeometryToModel: (prev: any) => prev,
            },
            style: { base: () => ({ w: 1 }), render: () => new Style() },
            decorations: { startFinish: {} },
          },
        },
      ],
    };

    const map = createMap();
    const initialLayers = map.getLayers().getLength();
    const manager = LayerManager.create(map, schema);

    // Only the user layer — empty startFinish must not add a decoration layer
    expect(map.getLayers().getLength()).toBe(initialLayers + 1);
    expect(map.getLayers().getArray().find((l) => l.get('id') === '__decoration_start_finish')).toBeUndefined();

    manager.dispose();
  });
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `npm test -- --watch=false`
Expected: FAIL — the first new spec expects a `__decoration_start_finish` layer that is not yet created (layer count is `initialLayers + 1`, not `+ 2`).

- [ ] **Step 3: Add the import**

In `projects/lib/src/lib/map-framework/runtime/layer-manager.ts`, after the existing decoration imports (after the `BufferDecorationManager` import, ~line 19), add:

```typescript
import { StartFinishDecorationManager } from './decorations/start-finish-decoration-manager';
```

- [ ] **Step 4: Widen the `decorationManagers` field type**

Replace the field declaration (~line 28):

```typescript
  private readonly decorationManagers: (ArrowDecorationManager | BufferDecorationManager)[] = [];
```

with:

```typescript
  private readonly decorationManagers: (
    | ArrowDecorationManager
    | BufferDecorationManager
    | StartFinishDecorationManager
  )[] = [];
```

- [ ] **Step 5: Add the construction block**

In the same file, immediately after the `arrows` block (after the closing `}` of `if (descriptor.feature.decorations?.arrows) { ... }`, ~line 99), insert:

```typescript
      if (descriptor.feature.decorations?.startFinish) {
        const sf = descriptor.feature.decorations.startFinish;
        if (sf.start || sf.finish || sf.collapsed) {
          this.decorationManagers.push(
            new StartFinishDecorationManager({
              map: this.map,
              parentLayer: layer,
              parentApi: api,
              config: sf,
            }),
          );
        }
      }
```

- [ ] **Step 6: Run the tests to verify they pass**

Run: `npm test -- --watch=false`
Expected: PASS — both new LayerManager specs green; all existing specs remain green.

- [ ] **Step 7: Commit**

```bash
git add projects/lib/src/lib/map-framework/runtime/layer-manager.ts projects/lib/src/lib/map-framework/runtime/layer-manager.spec.ts
git commit -m "feat(map-framework): wire startFinish decoration into LayerManager"
```

---

### Task 4: Dedicated demo `map-line-start-finish`

A standalone demo showing start/finish markers built from caller-supplied `Icon` styles (inline SVG data-URIs — keeps the demo asset-free while exercising the real `new Icon({ src })` path), plus a toggle that closes the loop to demonstrate the `collapsed` marker.

**Files:**
- Create: `projects/demo/src/app/map-line-start-finish/map-line-start-finish.component.ts`
- Create: `projects/demo/src/app/map-line-start-finish/map-line-start-finish.component.html`
- Create: `projects/demo/src/app/map-line-start-finish/map-line-start-finish.component.scss`
- Modify: `projects/demo/src/app/app.routes.ts` (append a route)

**Interfaces:**
- Consumes: `StartFinishDecoration`, `MapContext`, `VectorLayerApi`, `VectorLayerDescriptor` from the lib public API; `MapHostComponent`/`MapHostConfig`, `DemoHeaderComponent` from `../shared/...`; OL `Icon`, `Style`, `LineString`, `fromLonLat`.
- Produces: route `map-line-start-finish` → `MapLineStartFinishComponent`.

- [ ] **Step 1: Create the component class**

Create `projects/demo/src/app/map-line-start-finish/map-line-start-finish.component.ts`:

```typescript
import { Component, NgZone } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { LineString } from 'ol/geom';
import { fromLonLat } from 'ol/proj';
import Icon from 'ol/style/Icon';
import Stroke from 'ol/style/Stroke';
import Style from 'ol/style/Style';
import type {
  MapContext,
  StartFinishDecoration,
  VectorLayerApi,
  VectorLayerDescriptor,
} from '../../../../lib/src/lib/map-framework';
import { MapHostComponent, MapHostConfig } from '../shared/map-host/map-host.component';
import { DemoHeaderComponent } from '../shared/demo-header/demo-header.component';

type LineModel = { id: string; coordinates: [number, number][] };
type LineStyleOpts = { color: string; width: number };

const ROUTE_COORDINATES: [number, number][] = [
  [27.4745, 53.9130],
  [27.5060, 53.9110],
  [27.5350, 53.9050],
  [27.5619, 53.9023],
  [27.5900, 53.9080],
  [27.6150, 53.9150],
  [27.6400, 53.9100],
];

const svgIcon = (svg: string): string =>
  'data:image/svg+xml;utf8,' + encodeURIComponent(svg);

const START_ICON = svgIcon(
  '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24">' +
    '<circle cx="12" cy="12" r="9" fill="#16a34a" stroke="#ffffff" stroke-width="2"/></svg>',
);
const FINISH_ICON = svgIcon(
  '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24">' +
    '<rect x="3" y="3" width="18" height="18" rx="3" fill="#dc2626" stroke="#ffffff" stroke-width="2"/></svg>',
);
const COLLAPSED_ICON = svgIcon(
  '<svg xmlns="http://www.w3.org/2000/svg" width="26" height="26">' +
    '<circle cx="13" cy="13" r="10" fill="#7c3aed" stroke="#ffffff" stroke-width="2"/></svg>',
);

@Component({
  selector: 'app-map-line-start-finish',
  standalone: true,
  imports: [CommonModule, FormsModule, MapHostComponent, DemoHeaderComponent],
  templateUrl: './map-line-start-finish.component.html',
  styleUrl: './map-line-start-finish.component.scss',
})
export class MapLineStartFinishComponent {
  closed = false;
  layerVisible = true;

  private lineApi?: VectorLayerApi<LineModel, LineString>;

  private readonly startFinishConfig: StartFinishDecoration = {
    start: new Style({ image: new Icon({ src: START_ICON, anchor: [0.5, 0.5] }) }),
    finish: new Style({ image: new Icon({ src: FINISH_ICON, anchor: [0.5, 0.5] }) }),
    collapsed: new Style({ image: new Icon({ src: COLLAPSED_ICON, anchor: [0.5, 0.5] }) }),
  };

  readonly mapConfig: MapHostConfig<readonly VectorLayerDescriptor<any, any, any, any>[]> = {
    schema: {
      layers: [
        {
          id: 'line',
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
            decorations: {
              startFinish: this.startFinishConfig,
            },
          },
        },
      ],
    },
    view: { centerLonLat: [27.5619, 53.9023], zoom: 12 },
    osm: true,
  };

  constructor(private readonly zone: NgZone) {}

  onReady(ctx: MapContext): void {
    this.lineApi = ctx.layers['line'] as VectorLayerApi<LineModel, LineString>;
    this.lineApi.setModels(this.buildModels());
  }

  toggleClosed(): void {
    this.closed = !this.closed;
    this.zone.runOutsideAngular(() => {
      this.lineApi?.setModels(this.buildModels());
    });
  }

  toggleLayerVisible(): void {
    this.layerVisible = !this.layerVisible;
    this.lineApi?.setVisible(this.layerVisible);
  }

  private buildModels(): LineModel[] {
    const coordinates = this.closed
      ? [...ROUTE_COORDINATES, ROUTE_COORDINATES[0]]
      : ROUTE_COORDINATES;
    return [{ id: 'route', coordinates }];
  }
}
```

- [ ] **Step 2: Create the template**

Create `projects/demo/src/app/map-line-start-finish/map-line-start-finish.component.html`:

```html
<section class="map-container">
  <app-demo-header
    title="Маркеры старта/финиша линии"
    component="MapLineStartFinishComponent"
    description="Декларативные маркеры начала и конца LineString (старт/финиш) с обработкой замкнутого трека (collapsed)."
    [features]="['decorations.startFinish', 'collapsed marker', 'asset-agnostic Icon styles']"
    [interactions]="['Замкнуть/разомкнуть трек', 'Видимость слоя']"
  />

  <div class="map-layout">
    <aside class="map-info">
      <div class="map-info__header">
        <h3>Маркеры концов</h3>
      </div>

      <div class="control-group">
        <label class="control-label">Форма трека</label>
        <div class="control-buttons">
          <button
            type="button"
            class="btn"
            [class.btn--active]="closed"
            (click)="toggleClosed()"
          >
            {{ closed ? 'Разомкнуть трек' : 'Замкнуть трек' }}
          </button>
        </div>
      </div>

      <div class="control-group">
        <label class="control-label">Видимость слоя</label>
        <div class="control-buttons">
          <button
            type="button"
            class="btn"
            [class.btn--active]="layerVisible"
            (click)="toggleLayerVisible()"
          >
            {{ layerVisible ? 'Скрыть слой' : 'Показать слой' }}
          </button>
        </div>
      </div>

      <div class="map-info__hint">
        <p>Зелёный маркер — старт, красный — финиш.</p>
        <p>
          Когда трек замкнут (первая точка = последней), вместо наложения старт + финиш
          рисуется один фиолетовый <strong>collapsed</strong>-маркер.
        </p>
      </div>
    </aside>

    <mff-map-host class="map-canvas" [config]="mapConfig" (ready)="onReady($event)"></mff-map-host>
  </div>
</section>
```

- [ ] **Step 3: Create the styles**

Create `projects/demo/src/app/map-line-start-finish/map-line-start-finish.component.scss` with the same content as `projects/demo/src/app/map-line-buffer/map-line-buffer.component.scss` (the shared `.map-layout` / `.map-info` / `.control-*` / `.btn` / `.map-canvas` rules). Copy that file verbatim:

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

.control-label strong {
  color: #2563eb;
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

In `projects/demo/src/app/app.routes.ts`, add this entry to the `routes` array, after the `map-line-buffer` route (before the closing `];`):

```typescript
  {
    path: 'map-line-start-finish',
    data: {
      title: 'Маркеры старта/финиша линии',
      component: 'MapLineStartFinishComponent',
      description: 'Декларативные маркеры начала и конца LineString (старт/финиш) с обработкой замкнутого трека.',
    },
    loadComponent: () =>
      import('./map-line-start-finish/map-line-start-finish.component').then(
        (m) => m.MapLineStartFinishComponent,
      ),
  },
```

- [ ] **Step 5: Build the demo to verify it compiles**

Run: `npm run build:demo`
Expected: build succeeds with no TypeScript/template errors. (Confirms imports, the `StartFinishDecoration` type usage, and the route all compile.)

- [ ] **Step 6: Manual smoke check (optional but recommended)**

Run: `npm run start:demo` and open the demo, navigate to **Маркеры старта/финиша линии**.
Verify: green start marker at the route's first point, red finish at the last; clicking **Замкнуть трек** shows a single purple collapsed marker; **Скрыть слой** hides line + markers together. Stop the server when done.

- [ ] **Step 7: Commit**

```bash
git add projects/demo/src/app/map-line-start-finish/ projects/demo/src/app/app.routes.ts
git commit -m "docs(demo): add map-line-start-finish decoration demo"
```

---

### Task 5: Changelog

Document the feature in Russian, matching the existing decoration changelogs.

**Files:**
- Create: `docs/changelog/line-decorations-start-finish.md`

**Interfaces:** none (documentation only).

- [ ] **Step 1: Write the changelog**

Create `docs/changelog/line-decorations-start-finish.md`:

````markdown
# Line Decorations: маркеры старта/финиша

## Что нового

В `LineDecorations` добавлен новый тип декорации — **startFinish**. Позволяет
декларативно ставить маркеры в начало и конец LineString (старт/финиш) — частый
сценарий для треков и маршрутов.

Раньше это решалось на стороне приложения: либо отдельными icon-point-слоями на
каждого потребителя (дублируется, легко рассинхронить с линией), либо массивом
`Style[]` из `feature.style.render` с geometry-функциями (смешивает маркеры-аннотации
с базовым стилем линии). Теперь это одно поле в дескрипторе, а синхронизация маркеров
с геометрией — на стороне библиотеки.

## API

### Новый тип

```typescript
type StartFinishDecoration = {
  /** Маркер в первой точке линии (getFirstCoordinate()). */
  start?: Style | Style[];
  /** Маркер в последней точке линии (getLastCoordinate()). */
  finish?: Style | Style[];
  /**
   * Одиночный маркер, когда линия вырождена в точку (first == last):
   * рисуется ОДИН раз вместо наложения start + finish.
   * Если не задан — используется `start`, иначе `finish`.
   */
  collapsed?: Style | Style[];
};
```

Все поля опциональны. Стили — готовые OL `Style` (как `buffer.style`); иконку
(`new Icon({ src })`) собирает вызывающая сторона — библиотека остаётся asset-agnostic.

### Расширенный `LineDecorations`

```typescript
type LineDecorations = {
  arrows?: ArrowDecoration;
  buffer?: BufferDecoration;
  startFinish?: StartFinishDecoration;
};
```

### Использование

```typescript
{
  id: 'route-line',
  zIndex: 1,
  feature: {
    id: (m) => m.id,
    geometry: {
      fromModel: (m) => new LineString(m.coordinates),
      applyGeometryToModel: (prev) => prev,
    },
    style: {
      base: () => ({ color: '#2563eb', width: 4 }),
      render: (opts) => new Style({
        stroke: new Stroke({ color: opts.color, width: opts.width }),
      }),
    },
    decorations: {
      startFinish: {
        start: new Style({ image: new Icon({ src: startIconUrl, anchor: [0.5, 0.5] }) }),
        finish: new Style({ image: new Icon({ src: finishIconUrl, anchor: [0.5, 0.5] }) }),
        collapsed: new Style({ image: new Icon({ src: flagIconUrl, anchor: [0.5, 0.5] }) }),
      },
    },
  },
}
```

Библиотека автоматически:
- Создаёт внутренний point-слой поверх линии
- Ставит маркеры в `getFirstCoordinate()` / `getLastCoordinate()` геометрии
- Обрабатывает вырожденный случай (first == last) одним collapsed-маркером
- Пересчитывает позиции при изменении геометрии (drag, editing, смена моделей)
- Синхронизирует видимость и прозрачность с родительским слоем
- Освобождает ресурсы при dispose

### Семантика

- **Per-feature:** на каждую фичу — один старт (в первой координате геометрии) и
  один финиш (в последней). Для `MultiLineString` это первая координата первой
  суб-линии и последняя координата последней суб-линии — один старт + один финиш
  на всю геометрию, а не на каждую суб-линию.
- **collapsed:** при точном равенстве `first == last` (вырожденная линия или
  замкнутый трек) рисуется один маркер со стилем `collapsed ?? start ?? finish`.
- Любое из полей `start` / `finish` / `collapsed` может отсутствовать независимо.

### Z-index стек (снизу вверх)

`startFinish`-слой ставится на один слот выше стрелок — маркеры рисуются поверх всего:

```
buffer       (zIndex: parentZIndex)      — буферный полигон
parent line  (zIndex: parentZIndex + 1)  — линия (поднята при наличии buffer)
arrows       (zIndex: parentZIndex + 3)  — стрелки направления
startFinish  (zIndex: parentZIndex + 4)  — маркеры старта/финиша
```

Без `buffer` родитель не поднимается: `arrows = parentZIndex + 2`,
`startFinish = parentZIndex + 3`. В обоих случаях `startFinish` строго выше `arrows`.

### Поддерживаемые геометрии

- `LineString` — старт в первой координате, финиш в последней.
- `MultiLineString` — старт в `getFirstCoordinate()`, финиш в `getLastCoordinate()`
  всей геометрии.
- Другие типы геометрий — поле `startFinish` игнорируется.

## Демо

Рабочий пример — демо **map-line-start-finish**
(`projects/demo/src/app/map-line-start-finish/`) с переключателем «замкнуть трек»
для демонстрации collapsed-маркера.
````

- [ ] **Step 2: Commit**

```bash
git add docs/changelog/line-decorations-start-finish.md
git commit -m "docs(changelog): document startFinish line decoration"
```

---

## Self-Review

**1. Spec coverage** — every spec section maps to a task:

| Spec section | Task |
|---|---|
| Public API (`StartFinishDecoration` + `LineDecorations.startFinish`) | Task 1 |
| Семантика (per-feature, collapsed, partial config, geometry support) | Task 2 (manager logic) + tested in Task 2 specs |
| Z-index (`parentZ + 3`) | Task 2 (layer zIndex) + Task 3 (integration assertion) |
| Архитектура / манагер (lifecycle, RAF, sync, dispose) | Task 2 |
| Ранний skip пустого конфига | Task 3 (Step 5 + empty-config spec) |
| Подключение в `LayerManager` | Task 3 |
| Тесты (13 кейсов) | Task 2 spec + Task 3 spec |
| Демо `map-line-start-finish` | Task 4 |
| Чейнджлог | Task 5 |
| Затрагиваемые файлы | all create/modify paths listed per task |

No gaps.

**2. Placeholder scan** — no `TBD`/`TODO`/"handle edge cases"/"similar to" placeholders; every step contains complete, runnable code. Task 4 Step 3 (styles) instructs copying the existing buffer demo SCSS verbatim and includes the full file content inline, so the engineer never has to guess.

**3. Type consistency** — names verified across tasks: type `StartFinishDecoration` (fields `start`/`finish`/`collapsed`); class `StartFinishDecorationManager`; options type `StartFinishDecorationManagerOptions`; layer id `'__decoration_start_finish'`; feature ids `__startfinish_start_<i>` / `__startfinish_finish_<i>` / `__startfinish_collapsed_<i>`; methods `dispose()`, private `rebuild()` / `scheduleUpdate()` / `syncVisibility()` / `syncOpacity()`. The manager constructor option shape (`{ map, parentLayer, parentApi, config }`) matches both the Task 2 spec instantiations and the Task 3 `LayerManager` wiring. zIndex math (`parent + 3`; absolute `4` in Task 3 with no buffer) is consistent with the spec and the existing `arrows = parent + 2` convention.
