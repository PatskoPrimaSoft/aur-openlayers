# baseLayers (подложки карты) — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Секция `baseLayers` в `MapSchema` + API `ctx.baseLayers` (`set`/`current`/`onChange`): библиотека владеет base-слоями карты — создаёт стартовую подложку, атомарно переключает (create-then-swap), держит её ниже векторных слоёв и чистит в `dispose()`.

**Architecture:** Новый изолированный модуль `runtime/base-layers.ts` (класс `BaseLayersManager`) по образцу `PopupHost`; `LayerManager` создаёт его при заданной секции схемы и прокидывает в `createMapContext` пятым параметром. Порядок гарантируется констан­той `BASE_LAYERS_ZINDEX_FLOOR = -1_000_000` (base-слой i получает `FLOOR + i`).

**Tech Stack:** Angular 19 workspace, OpenLayers (`ol`), Jasmine/Karma (ChromeHeadless).

**Спека:** `docs/superpowers/specs/2026-07-06-base-layers-design.md` (одобрена).

## Global Constraints

- Тесты живут только в `projects/lib` (Jasmine/Karma). Команда одного spec-файла:
  `npx ng test lib --include='**/base-layers.spec.ts' --watch=false --browsers=ChromeHeadless`
- `projects/lib/src/public-api.ts` **не трогать**: новые типы экспортируются автоматически через `map-framework/index.ts` (`export * from './public/types'`).
- Точное значение константы: `BASE_LAYERS_ZINDEX_FLOOR = -1_000_000`.
- JSDoc, документация, changelog — на русском.
- Версию в `projects/lib/package.json` в этом плане **не поднимать** (изменение версии в master = триггер публикации npm). Черновик changelog — да; файл `changelog/<версия>.md` — при релизе, вне плана.
- Демо импортирует библиотеку по относительному пути `../../../../lib/src/lib/map-framework` (не через собранный пакет).
- Поведение без секции `baseLayers` не меняется ни в чём; `ctx.baseLayers === undefined`.

---

### Task 1: Публичные типы + `BaseLayersManager`: создание и валидация

**Files:**
- Modify: `projects/lib/src/lib/map-framework/public/types.ts`
- Create: `projects/lib/src/lib/map-framework/runtime/base-layers.ts`
- Test: `projects/lib/src/lib/map-framework/runtime/base-layers.spec.ts`

**Interfaces:**
- Consumes: `ol/Map`, `ol/layer/Layer`, существующий тип `Unsubscribe` из `public/types.ts`.
- Produces:
  - `BASE_LAYERS_ZINDEX_FLOOR: number` (экспорт из `public/types.ts`);
  - `type BaseLayerDefinition = { id: string; create: () => Layer[] }`;
  - `interface BaseLayersApi { set(id: string): void; current(): string; onChange(cb): Unsubscribe }`;
  - секция `baseLayers?: { definitions: readonly BaseLayerDefinition[]; initial: string }` в `MapSchema`; поле `baseLayers?: BaseLayersApi` в `MapContext`;
  - `class BaseLayersManager` с конструктором `(map: OlMap, config: BaseLayersConfig)` и методом `current(): string` (методы `set`/`onChange`/`dispose` добавят Task 2–3).

- [ ] **Step 1: Написать падающие тесты**

Создать `projects/lib/src/lib/map-framework/runtime/base-layers.spec.ts`:

```typescript
import Map from 'ol/Map';
import TileLayer from 'ol/layer/Tile';
import View from 'ol/View';

import { BASE_LAYERS_ZINDEX_FLOOR } from '../public/types';
import { BaseLayersManager } from './base-layers';

const createMap = () =>
  new Map({
    target: document.createElement('div'),
    view: new View({ center: [0, 0], zoom: 2 }),
    layers: [],
  });

describe('BaseLayersManager', () => {
  describe('создание', () => {
    it('монтирует initial-подложку с zIndex = FLOOR + i в порядке массива фабрики', () => {
      const map = createMap();
      const lower = new TileLayer();
      const upper = new TileLayer();
      const manager = new BaseLayersManager(map, {
        definitions: [{ id: 'sea', create: () => [lower, upper] }],
        initial: 'sea',
      });

      expect(map.getLayers().getArray()).toEqual([lower, upper]);
      expect(lower.getZIndex()).toBe(BASE_LAYERS_ZINDEX_FLOOR);
      expect(upper.getZIndex()).toBe(BASE_LAYERS_ZINDEX_FLOOR + 1);
      expect(manager.current()).toBe('sea');
    });

    it('бросает, если initial отсутствует в definitions (карта не тронута)', () => {
      const map = createMap();
      expect(
        () =>
          new BaseLayersManager(map, {
            definitions: [{ id: 'osm', create: () => [new TileLayer()] }],
            initial: 'missing',
          }),
      ).toThrowError(/initial/);
      expect(map.getLayers().getLength()).toBe(0);
    });

    it('бросает при дубликатах id в definitions (карта не тронута)', () => {
      const map = createMap();
      expect(
        () =>
          new BaseLayersManager(map, {
            definitions: [
              { id: 'osm', create: () => [new TileLayer()] },
              { id: 'osm', create: () => [new TileLayer()] },
            ],
            initial: 'osm',
          }),
      ).toThrowError(/duplicate/);
      expect(map.getLayers().getLength()).toBe(0);
    });
  });
});
```

- [ ] **Step 2: Убедиться, что тесты падают**

Run: `npx ng test lib --include='**/base-layers.spec.ts' --watch=false --browsers=ChromeHeadless`
Expected: FAIL — сборка падает: модуль `./base-layers` не найден / `BASE_LAYERS_ZINDEX_FLOOR` не экспортируется.

- [ ] **Step 3: Добавить публичные типы в `types.ts`**

В `projects/lib/src/lib/map-framework/public/types.ts`:

3.1. К импортам (после `import type Geometry from 'ol/geom/Geometry';`) добавить:

```typescript
import type Layer from 'ol/layer/Layer';
```

3.2. Непосредственно **перед** JSDoc типа `MapContext` (`/** * Минимальный контекст, доступный обработчикам взаимодействий. ...`) вставить блок:

```typescript
/**
 * Нижняя граница диапазона zIndex, зарезервированного под base-слои (подложки).
 * Base-слои получают zIndex = BASE_LAYERS_ZINDEX_FLOOR + i (i — индекс слоя
 * внутри подложки). Гарантия «подложка ниже векторных слоёв схемы» действует,
 * пока потребитель не назначает векторным слоям zIndex ниже этой границы:
 * диапазон ниже неё зарезервирован библиотекой.
 */
export const BASE_LAYERS_ZINDEX_FLOOR = -1_000_000;

/**
 * Определение одной подложки (base layer) карты.
 *
 * @example
 * const osm: BaseLayerDefinition = { id: 'OSM', create: () => [new TileLayer({ source: new OSM() })] };
 */
export type BaseLayerDefinition = {
  /** Идентификатор подложки на стороне потребителя ('OSM', 'YA-SATS', ...). */
  id: string;
  /**
   * Фабрика слоёв подложки. Вызывается при каждом переключении на эту подложку
   * (слои пересоздаются, кэшировать их не нужно).
   * Массив — для составных подложек: гибрид = спутник + подписи,
   * морская = OSM + seamark-оверлей. Порядок в массиве = порядок отрисовки
   * (первый — нижний).
   * Обычно это TileLayer (XYZ-источники), но допустим любой Layer:
   * WMS (ImageLayer), векторные тайлы (VectorTileLayer) и т.п.
   */
  create: () => Layer[];
};

/**
 * API управления подложками карты (`ctx.baseLayers`).
 *
 * @example
 * ctx.baseLayers?.set('YA-SATS');
 */
export interface BaseLayersApi {
  /**
   * Заменить текущую подложку на подложку с этим id: новые слои создаются
   * фабрикой, старые снимаются с карты (create-then-swap), новые вставляются
   * ниже векторных слоёв схемы.
   * Повторный set с текущим id — no-op (слои не пересоздаются).
   * Неизвестный id — no-op + console.warn.
   * Исключение из фабрики пропагируется; карта остаётся на прежней подложке.
   */
  set: (id: string) => void;
  /** id текущей подложки. */
  current: () => string;
  /**
   * Подписка на смену подложки. Колбэки зовутся синхронно после успешного set
   * (внутри колбэка current() уже возвращает новый id), не зовутся на no-op.
   * @returns функция отписки.
   */
  onChange: (cb: (id: string) => void) => Unsubscribe;
}
```

3.3. В типе `MapContext` после строки `popupHost?: PopupHostApi;` добавить:

```typescript
  /**
   * Управление базовыми слоями (подложками).
   * Присутствует ТОЛЬКО если в MapSchema задана секция baseLayers
   * (иначе undefined — как popupHost).
   */
  baseLayers?: BaseLayersApi;
```

3.4. В интерфейсе `MapSchema` после строки `layers: Layers;` добавить:

```typescript
  /**
   * Базовые слои (подложки) карты. Если секция задана, библиотека владеет
   * base-слоями: создаёт initial при инициализации и атомарно заменяет их
   * при ctx.baseLayers.set(). Если НЕ задана — поведение как сейчас
   * (библиотека base-слои не трогает), ctx.baseLayers === undefined.
   */
  baseLayers?: {
    definitions: readonly BaseLayerDefinition[];
    /** id стартовой подложки; обязан присутствовать в definitions. */
    initial: string;
  };
```

- [ ] **Step 4: Создать `runtime/base-layers.ts` (конструктор + `current`)**

```typescript
import type OlMap from 'ol/Map';
import type Layer from 'ol/layer/Layer';

import { BASE_LAYERS_ZINDEX_FLOOR } from '../public/types';
import type { BaseLayerDefinition } from '../public/types';

/**
 * Конфигурация base-слоёв (структурно совпадает с MapSchema['baseLayers']).
 */
export type BaseLayersConfig = {
  definitions: readonly BaseLayerDefinition[];
  initial: string;
};

/**
 * Владение base-слоями карты: монтирование initial-подложки, переключение,
 * очистка. Публичный контракт — BaseLayersApi (ctx.baseLayers).
 */
export class BaseLayersManager {
  private readonly defs = new Map<string, BaseLayerDefinition>();
  private layers: Layer[] = [];
  private currentId: string;

  constructor(private readonly map: OlMap, config: BaseLayersConfig) {
    config.definitions.forEach((def) => {
      if (this.defs.has(def.id)) {
        throw new Error(`[baseLayers] duplicate definition id "${def.id}"`);
      }
      this.defs.set(def.id, def);
    });
    const initial = this.defs.get(config.initial);
    if (!initial) {
      throw new Error(
        `[baseLayers] initial id "${config.initial}" is not present in definitions`,
      );
    }
    this.currentId = config.initial;
    this.mount(initial.create());
  }

  /** id текущей подложки. */
  current(): string {
    return this.currentId;
  }

  private mount(layers: Layer[]): void {
    layers.forEach((layer, i) => {
      layer.setZIndex(BASE_LAYERS_ZINDEX_FLOOR + i);
      this.map.addLayer(layer);
    });
    this.layers = layers;
  }
}
```

Примечание: в этом файле `Map` — глобальный JS `Map` (из `ol/Map` импортирован только тип `OlMap`), коллизии нет.

- [ ] **Step 5: Убедиться, что тесты проходят**

Run: `npx ng test lib --include='**/base-layers.spec.ts' --watch=false --browsers=ChromeHeadless`
Expected: PASS (3 теста).

- [ ] **Step 6: Commit**

```bash
git add projects/lib/src/lib/map-framework/public/types.ts projects/lib/src/lib/map-framework/runtime/base-layers.ts projects/lib/src/lib/map-framework/runtime/base-layers.spec.ts
git commit -m "feat: baseLayers public types + BaseLayersManager init/validation"
```

---

### Task 2: `BaseLayersManager.set()` — create-then-swap

**Files:**
- Modify: `projects/lib/src/lib/map-framework/runtime/base-layers.ts`
- Test: `projects/lib/src/lib/map-framework/runtime/base-layers.spec.ts`

**Interfaces:**
- Consumes: `BaseLayersManager` из Task 1 (поля `defs`, `layers`, `currentId`, метод `mount`).
- Produces: `set(id: string): void` — семантика: текущий id → тихий no-op; неизвестный id → `console.warn` + no-op; иначе create-then-swap. Оповещение подписчиков добавит Task 3.

- [ ] **Step 1: Добавить падающие тесты**

В `base-layers.spec.ts`, внутрь `describe('BaseLayersManager', ...)` после блока `describe('создание', ...)`:

```typescript
  describe('set()', () => {
    it('меняет подложку create-then-swap: старые слои сняты, новые с zIndex = FLOOR + i', () => {
      const map = createMap();
      const a = new TileLayer();
      const b0 = new TileLayer();
      const b1 = new TileLayer();
      const manager = new BaseLayersManager(map, {
        definitions: [
          { id: 'a', create: () => [a] },
          { id: 'b', create: () => [b0, b1] },
        ],
        initial: 'a',
      });

      manager.set('b');

      expect(map.getLayers().getArray()).toEqual([b0, b1]);
      expect(b0.getZIndex()).toBe(BASE_LAYERS_ZINDEX_FLOOR);
      expect(b1.getZIndex()).toBe(BASE_LAYERS_ZINDEX_FLOOR + 1);
      expect(manager.current()).toBe('b');

      // обратное переключение с составной подложки: снимаются ОБА её слоя
      manager.set('a');
      expect(map.getLayers().getArray()).toEqual([a]);
      expect(manager.current()).toBe('a');
    });

    it('set с текущим id — no-op: фабрика не вызывается повторно, инстансы те же', () => {
      const map = createMap();
      const a = new TileLayer();
      const createA = jasmine.createSpy('createA').and.returnValue([a]);
      const manager = new BaseLayersManager(map, {
        definitions: [{ id: 'a', create: createA }],
        initial: 'a',
      });
      expect(createA).toHaveBeenCalledTimes(1);

      manager.set('a');

      expect(createA).toHaveBeenCalledTimes(1);
      expect(map.getLayers().getArray()).toEqual([a]);
    });

    it('set с неизвестным id — no-op + console.warn', () => {
      const warn = spyOn(console, 'warn');
      const map = createMap();
      const a = new TileLayer();
      const manager = new BaseLayersManager(map, {
        definitions: [{ id: 'a', create: () => [a] }],
        initial: 'a',
      });

      manager.set('missing');

      expect(warn).toHaveBeenCalled();
      expect(map.getLayers().getArray()).toEqual([a]);
      expect(manager.current()).toBe('a');
    });

    it('исключение из фабрики пропагируется, карта остаётся на прежней подложке', () => {
      const map = createMap();
      const a = new TileLayer();
      const manager = new BaseLayersManager(map, {
        definitions: [
          { id: 'a', create: () => [a] },
          {
            id: 'broken',
            create: () => {
              throw new Error('factory failed');
            },
          },
        ],
        initial: 'a',
      });

      expect(() => manager.set('broken')).toThrowError('factory failed');
      expect(map.getLayers().getArray()).toEqual([a]);
      expect(manager.current()).toBe('a');
    });
  });
```

- [ ] **Step 2: Убедиться, что новые тесты падают**

Run: `npx ng test lib --include='**/base-layers.spec.ts' --watch=false --browsers=ChromeHeadless`
Expected: FAIL — сборка падает: у `BaseLayersManager` нет метода `set`.

- [ ] **Step 3: Реализовать `set()` и `unmount()`**

В `base-layers.ts` после `current()` добавить:

```typescript
  /**
   * Сменить подложку (create-then-swap). Текущий id — тихий no-op;
   * неизвестный id — no-op + console.warn; исключение из фабрики
   * пропагируется, карта остаётся на прежней подложке.
   */
  set(id: string): void {
    if (id === this.currentId) return;
    const def = this.defs.get(id);
    if (!def) {
      console.warn(`[baseLayers] unknown base layer id "${id}" — ignored`);
      return;
    }
    const next = def.create(); // бросила — карта не тронута
    this.unmount();
    this.mount(next);
    this.currentId = id;
  }
```

и приватный метод после `mount`:

```typescript
  private unmount(): void {
    this.layers.forEach((layer) => this.map.removeLayer(layer));
    this.layers = [];
  }
```

- [ ] **Step 4: Убедиться, что тесты проходят**

Run: `npx ng test lib --include='**/base-layers.spec.ts' --watch=false --browsers=ChromeHeadless`
Expected: PASS (7 тестов).

- [ ] **Step 5: Commit**

```bash
git add projects/lib/src/lib/map-framework/runtime/base-layers.ts projects/lib/src/lib/map-framework/runtime/base-layers.spec.ts
git commit -m "feat: BaseLayersManager.set() with create-then-swap semantics"
```

---

### Task 3: `onChange` + `dispose`

**Files:**
- Modify: `projects/lib/src/lib/map-framework/runtime/base-layers.ts`
- Test: `projects/lib/src/lib/map-framework/runtime/base-layers.spec.ts`

**Interfaces:**
- Consumes: `BaseLayersManager` из Task 1–2; тип `BaseLayersApi`, `Unsubscribe` из `public/types.ts`.
- Produces: класс объявляет `implements BaseLayersApi`; `onChange(cb: (id: string) => void): Unsubscribe`; `dispose(): void`. После `dispose`: `set` — тихий no-op, `onChange` — пустая отписка без регистрации, `current()` — последний id.

- [ ] **Step 1: Добавить падающие тесты**

В `base-layers.spec.ts`, внутрь `describe('BaseLayersManager', ...)` после блока `describe('set()', ...)`:

```typescript
  describe('onChange / dispose', () => {
    const createTwoDefs = () => {
      const map = createMap();
      const manager = new BaseLayersManager(map, {
        definitions: [
          { id: 'a', create: () => [new TileLayer()] },
          { id: 'b', create: () => [new TileLayer()] },
        ],
        initial: 'a',
      });
      return { map, manager };
    };

    it('onChange зовётся после смены; внутри колбэка current() — уже новый id', () => {
      const { manager } = createTwoDefs();
      const seen: string[] = [];
      manager.onChange((id) => seen.push(`${id}:${manager.current()}`));

      manager.set('b');

      expect(seen).toEqual(['b:b']);
    });

    it('onChange не зовётся на no-op (тот же id, неизвестный id)', () => {
      spyOn(console, 'warn');
      const { manager } = createTwoDefs();
      const cb = jasmine.createSpy('cb');
      manager.onChange(cb);

      manager.set('a');
      manager.set('missing');

      expect(cb).not.toHaveBeenCalled();
    });

    it('отписка прекращает уведомления', () => {
      const { manager } = createTwoDefs();
      const cb = jasmine.createSpy('cb');
      const off = manager.onChange(cb);
      off();

      manager.set('b');

      expect(cb).not.toHaveBeenCalled();
    });

    it('dispose снимает base-слои; set после dispose — тихий no-op', () => {
      const { map, manager } = createTwoDefs();
      const cb = jasmine.createSpy('cb');
      manager.onChange(cb);

      manager.dispose();

      expect(map.getLayers().getLength()).toBe(0);
      manager.set('b');
      expect(map.getLayers().getLength()).toBe(0);
      expect(cb).not.toHaveBeenCalled();
      expect(manager.current()).toBe('a');
    });

    it('onChange после dispose возвращает пустую отписку и не регистрирует колбэк', () => {
      const { manager } = createTwoDefs();
      manager.dispose();

      const cb = jasmine.createSpy('cb');
      const off = manager.onChange(cb);

      expect(off).toEqual(jasmine.any(Function));
      off(); // не бросает
      expect(cb).not.toHaveBeenCalled();
    });
  });
```

- [ ] **Step 2: Убедиться, что новые тесты падают**

Run: `npx ng test lib --include='**/base-layers.spec.ts' --watch=false --browsers=ChromeHeadless`
Expected: FAIL — сборка падает: нет методов `onChange`/`dispose`.

- [ ] **Step 3: Завершить класс**

Привести `base-layers.ts` к финальному виду (полный файл):

```typescript
import type OlMap from 'ol/Map';
import type Layer from 'ol/layer/Layer';

import { BASE_LAYERS_ZINDEX_FLOOR } from '../public/types';
import type { BaseLayerDefinition, BaseLayersApi, Unsubscribe } from '../public/types';

/**
 * Конфигурация base-слоёв (структурно совпадает с MapSchema['baseLayers']).
 */
export type BaseLayersConfig = {
  definitions: readonly BaseLayerDefinition[];
  initial: string;
};

/**
 * Владение base-слоями карты: монтирование initial-подложки, переключение,
 * очистка. Публичный контракт — BaseLayersApi (ctx.baseLayers).
 */
export class BaseLayersManager implements BaseLayersApi {
  private readonly defs = new Map<string, BaseLayerDefinition>();
  private layers: Layer[] = [];
  private currentId: string;
  private readonly subscribers = new Set<(id: string) => void>();
  private disposed = false;

  constructor(private readonly map: OlMap, config: BaseLayersConfig) {
    config.definitions.forEach((def) => {
      if (this.defs.has(def.id)) {
        throw new Error(`[baseLayers] duplicate definition id "${def.id}"`);
      }
      this.defs.set(def.id, def);
    });
    const initial = this.defs.get(config.initial);
    if (!initial) {
      throw new Error(
        `[baseLayers] initial id "${config.initial}" is not present in definitions`,
      );
    }
    this.currentId = config.initial;
    this.mount(initial.create());
  }

  /**
   * Сменить подложку (create-then-swap). Текущий id — тихий no-op;
   * неизвестный id — no-op + console.warn; исключение из фабрики
   * пропагируется, карта остаётся на прежней подложке.
   * После dispose — тихий no-op.
   */
  set(id: string): void {
    if (this.disposed || id === this.currentId) return;
    const def = this.defs.get(id);
    if (!def) {
      console.warn(`[baseLayers] unknown base layer id "${id}" — ignored`);
      return;
    }
    const next = def.create(); // бросила — карта не тронута
    this.unmount();
    this.mount(next);
    this.currentId = id;
    this.subscribers.forEach((cb) => cb(id));
  }

  /** id текущей подложки. */
  current(): string {
    return this.currentId;
  }

  /**
   * Подписка на смену подложки. Зовётся синхронно после успешного set,
   * не зовётся на no-op. После dispose возвращает пустую отписку.
   */
  onChange(cb: (id: string) => void): Unsubscribe {
    if (this.disposed) return () => {};
    this.subscribers.add(cb);
    return () => this.subscribers.delete(cb);
  }

  /** Снять base-слои с карты и очистить подписчиков. Повторный вызов — no-op. */
  dispose(): void {
    if (this.disposed) return;
    this.unmount();
    this.subscribers.clear();
    this.disposed = true;
  }

  private mount(layers: Layer[]): void {
    layers.forEach((layer, i) => {
      layer.setZIndex(BASE_LAYERS_ZINDEX_FLOOR + i);
      this.map.addLayer(layer);
    });
    this.layers = layers;
  }

  private unmount(): void {
    this.layers.forEach((layer) => this.map.removeLayer(layer));
    this.layers = [];
  }
}
```

- [ ] **Step 4: Убедиться, что тесты проходят**

Run: `npx ng test lib --include='**/base-layers.spec.ts' --watch=false --browsers=ChromeHeadless`
Expected: PASS (12 тестов).

- [ ] **Step 5: Commit**

```bash
git add projects/lib/src/lib/map-framework/runtime/base-layers.ts projects/lib/src/lib/map-framework/runtime/base-layers.spec.ts
git commit -m "feat: BaseLayersManager onChange subscription and dispose"
```

---

### Task 4: Интеграция в `LayerManager` и `createMapContext`

**Files:**
- Modify: `projects/lib/src/lib/map-framework/runtime/map-context.ts`
- Modify: `projects/lib/src/lib/map-framework/runtime/layer-manager.ts`
- Test: `projects/lib/src/lib/map-framework/runtime/base-layers.spec.ts`

**Interfaces:**
- Consumes: `BaseLayersManager` (Task 1–3), `createMapContext(map, layers, popupHost?, scheduler?)` (текущая сигнатура), `LayerManager.create(map, schema)` / `dispose()`.
- Produces: `createMapContext(map, layers, popupHost?, scheduler?, baseLayers?: BaseLayersApi)` — пятый опциональный параметр, попадает в поле `ctx.baseLayers`; `LayerManager` создаёт `BaseLayersManager` **до** векторных слоёв и зовёт его `dispose()` в своём `dispose()`.

- [ ] **Step 1: Написать падающие интеграционные тесты**

В `base-layers.spec.ts` добавить импорты (в шапку файла):

```typescript
import Point from 'ol/geom/Point';
import Style from 'ol/style/Style';

import type { MapSchema, VectorLayerDescriptor } from '../public/types';
import { LayerManager } from './layer-manager';
```

и новый top-level `describe` после `describe('BaseLayersManager', ...)`:

```typescript
type PointModel = { id: string; coords: [number, number] };

const pointsLayer = (zIndex?: number): VectorLayerDescriptor<any, any, any, any> => ({
  id: 'points',
  ...(zIndex !== undefined ? { zIndex } : {}),
  feature: {
    id: (m: PointModel) => m.id,
    geometry: {
      fromModel: (m: PointModel) => new Point(m.coords),
      applyGeometryToModel: (prev: PointModel) => prev,
    },
    style: {
      base: () => ({ color: 'red' }),
      render: () => new Style(),
    },
  },
});

describe('LayerManager + baseLayers', () => {
  it('создаёт initial-подложку, отдаёт ctx.baseLayers; подложка ниже векторного слоя с отрицательным zIndex', () => {
    const map = createMap();
    const base = new TileLayer();
    const schema: MapSchema<readonly VectorLayerDescriptor<any, any, any, any>[]> = {
      layers: [pointsLayer(-5)],
      baseLayers: {
        definitions: [{ id: 'osm', create: () => [base] }],
        initial: 'osm',
      },
    };
    const manager = LayerManager.create(map, schema);
    const ctx = manager.getContext();

    expect(ctx.baseLayers).toBeDefined();
    expect(ctx.baseLayers!.current()).toBe('osm');
    expect(map.getLayers().getLength()).toBe(2); // base + векторный слой схемы

    const vector = manager.getLayer('points')!;
    expect(base.getZIndex()).toBe(BASE_LAYERS_ZINDEX_FLOOR);
    expect(base.getZIndex()!).toBeLessThan(vector.getZIndex()!); // -1_000_000 < -5

    manager.dispose();
    expect(map.getLayers().getLength()).toBe(0); // base-слои сняты вместе с остальным
  });

  it('set() не пересоздаёт векторные слои (те же инстансы на карте)', () => {
    const map = createMap();
    const schema: MapSchema<readonly VectorLayerDescriptor<any, any, any, any>[]> = {
      layers: [pointsLayer()],
      baseLayers: {
        definitions: [
          { id: 'a', create: () => [new TileLayer()] },
          { id: 'b', create: () => [new TileLayer()] },
        ],
        initial: 'a',
      },
    };
    const manager = LayerManager.create(map, schema);
    const vectorBefore = manager.getLayer('points')!;

    manager.getContext().baseLayers!.set('b');

    expect(manager.getLayer('points')).toBe(vectorBefore);
    expect(map.getLayers().getArray()).toContain(vectorBefore);
    expect(manager.getContext().baseLayers!.current()).toBe('b');

    manager.dispose();
  });

  it('без секции baseLayers: ctx.baseLayers === undefined, библиотека не добавляет base-слоёв', () => {
    const map = createMap();
    const schema: MapSchema<readonly VectorLayerDescriptor<any, any, any, any>[]> = {
      layers: [pointsLayer()],
    };
    const manager = LayerManager.create(map, schema);

    expect(manager.getContext().baseLayers).toBeUndefined();
    expect(map.getLayers().getLength()).toBe(1); // только векторный слой схемы

    manager.dispose();
  });
});
```

- [ ] **Step 2: Убедиться, что новые тесты падают**

Run: `npx ng test lib --include='**/base-layers.spec.ts' --watch=false --browsers=ChromeHeadless`
Expected: FAIL — `ctx.baseLayers` undefined при заданной секции (первые два теста); третий тест уже проходит.

- [ ] **Step 3: Пробросить API через `createMapContext`**

Привести `projects/lib/src/lib/map-framework/runtime/map-context.ts` к виду (полный файл; изменения — импорт `BaseLayersApi`, пятый параметр и поле `baseLayers`):

```typescript
import type OlMap from 'ol/Map';

import type { BaseLayersApi, BatchOptions, MapContext, PopupHostApi, VectorLayerApi, ViewFitOptions } from '../public/types';
import { FlushScheduler } from './scheduler';
import { collectLayersExtent, toOlFitOptions } from './fit-layer.utils';
import { createExportImage } from './export/export-image';

export const createMapContext = (
  map: OlMap,
  layers: Record<string, VectorLayerApi<any, any>>,
  popupHost?: PopupHostApi,
  scheduler: FlushScheduler = new FlushScheduler(),
  baseLayers?: BaseLayersApi,
): MapContext => {
  return {
    map,
    layers,
    popupHost,
    baseLayers,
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

- [ ] **Step 4: Создание и очистка в `LayerManager`**

В `projects/lib/src/lib/map-framework/runtime/layer-manager.ts`:

4.1. Импорт:

```typescript
import { BaseLayersManager } from './base-layers';
```

4.2. Поле класса (рядом с `private readonly popupHost`):

```typescript
  private readonly baseLayers: BaseLayersManager | undefined;
```

4.3. В конструкторе — между созданием `popupHost`/`scheduler` и `createMapContext` (base-слои монтируются ДО векторных слоёв схемы):

```typescript
    const baseLayers = schema.baseLayers
      ? new BaseLayersManager(this.map, schema.baseLayers)
      : undefined;
    this.baseLayers = baseLayers;
    const ctx = createMapContext(this.map, this.apis, popupHost, scheduler, baseLayers);
```

(строка `const ctx = createMapContext(this.map, this.apis, popupHost, scheduler);` заменяется приведённой выше.)

4.4. В `dispose()` — после снятия векторных слоёв добавить последней строкой:

```typescript
    this.baseLayers?.dispose();
```

- [ ] **Step 5: Убедиться, что все тесты проходят (включая регрессию)**

Run: `npx ng test lib --include='**/base-layers.spec.ts' --watch=false --browsers=ChromeHeadless`
Expected: PASS (15 тестов).

Run: `npx ng test lib --watch=false --browsers=ChromeHeadless`
Expected: PASS — весь набор библиотеки, без регрессий.

- [ ] **Step 6: Commit**

```bash
git add projects/lib/src/lib/map-framework/runtime/map-context.ts projects/lib/src/lib/map-framework/runtime/layer-manager.ts projects/lib/src/lib/map-framework/runtime/base-layers.spec.ts
git commit -m "feat: wire baseLayers into LayerManager and MapContext"
```

---

### Task 5: Демо-роут `map-base-layers` + поддержка в демо-MapHost

**Files:**
- Modify: `projects/demo/src/app/shared/map-host/map-host.component.ts:74-77`
- Create: `projects/demo/src/app/map-base-layers/map-base-layers.component.ts`
- Create: `projects/demo/src/app/map-base-layers/map-base-layers.component.html`
- Create: `projects/demo/src/app/map-base-layers/map-base-layers.component.scss`
- Modify: `projects/demo/src/app/app.routes.ts` (добавить маршрут в конец массива)

**Interfaces:**
- Consumes: `BaseLayerDefinition`, `MapContext.baseLayers` (Task 1, 4); `MapHostComponent`/`MapHostConfig`, `DemoHeaderComponent` (существующие).
- Produces: демо-страница `/map-base-layers`; демо-`MapHostComponent` не добавляет жёсткий OSM при заданной `schema.baseLayers`.

- [ ] **Step 1: Демо-MapHost — не добавлять OSM при заданной секции**

В `map-host.component.ts` заменить:

```typescript
      const layers: TileLayer[] = [];
      if (this.config.osm ?? true) {
        layers.push(new TileLayer({ source: new OSM() }));
      }
```

на:

```typescript
      const layers: TileLayer[] = [];
      // При заданной schema.baseLayers подложками владеет библиотека — флаг osm игнорируется.
      if ((this.config.osm ?? true) && !schema.baseLayers) {
        layers.push(new TileLayer({ source: new OSM() }));
      }
```

- [ ] **Step 2: Компонент демо**

`projects/demo/src/app/map-base-layers/map-base-layers.component.ts`:

```typescript
import { Component } from '@angular/core';
import { CommonModule } from '@angular/common';
import { Point } from 'ol/geom';
import { fromLonLat } from 'ol/proj';
import TileLayer from 'ol/layer/Tile';
import OSM from 'ol/source/OSM';
import XYZ from 'ol/source/XYZ';
import CircleStyle from 'ol/style/Circle';
import Fill from 'ol/style/Fill';
import Stroke from 'ol/style/Stroke';
import Style from 'ol/style/Style';
import type {
  BaseLayerDefinition,
  MapContext,
  VectorLayerApi,
  VectorLayerDescriptor,
} from '../../../../lib/src/lib/map-framework';
import { MapHostComponent, MapHostConfig } from '../shared/map-host/map-host.component';
import { DemoHeaderComponent } from '../shared/demo-header/demo-header.component';

type PortModel = { id: string; name: string; lonLat: [number, number] };
type PointStyleOpts = { color: string };

const PORTS: PortModel[] = [
  { id: 'gdansk', name: 'Гданьск', lonLat: [18.6466, 54.352] },
  { id: 'gdynia', name: 'Гдыня', lonLat: [18.5305, 54.5189] },
  { id: 'hel', name: 'Хель', lonLat: [18.8009, 54.6081] },
];

const BASE_LAYER_DEFINITIONS: BaseLayerDefinition[] = [
  { id: 'osm', create: () => [new TileLayer({ source: new OSM() })] },
  {
    id: 'topo',
    create: () => [
      new TileLayer({
        source: new XYZ({
          url: 'https://tile.opentopomap.org/{z}/{x}/{y}.png',
          attributions: '© OpenTopoMap (CC-BY-SA)',
        }),
      }),
    ],
  },
  {
    // Составная подложка: базовая карта + прозрачный seamark-оверлей.
    id: 'sea',
    create: () => [
      new TileLayer({ source: new OSM() }),
      new TileLayer({
        source: new XYZ({
          url: 'https://tiles.openseamap.org/seamark/{z}/{x}/{y}.png',
          attributions: '© OpenSeaMap',
        }),
      }),
    ],
  },
];

@Component({
  selector: 'app-map-base-layers',
  standalone: true,
  imports: [CommonModule, MapHostComponent, DemoHeaderComponent],
  templateUrl: './map-base-layers.component.html',
  styleUrl: './map-base-layers.component.scss',
})
export class MapBaseLayersComponent {
  readonly options = [
    { id: 'osm', label: 'OSM' },
    { id: 'topo', label: 'Топографическая' },
    { id: 'sea', label: 'Морская (OSM + seamark)' },
  ];

  currentId = 'osm';

  private ctx?: MapContext;

  readonly mapConfig: MapHostConfig<readonly VectorLayerDescriptor<any, any, any, any>[]> = {
    schema: {
      layers: [
        {
          id: 'ports',
          zIndex: 1,
          feature: {
            id: (m: PortModel) => m.id,
            geometry: {
              fromModel: (m: PortModel) => new Point(fromLonLat(m.lonLat)),
              applyGeometryToModel: (prev: PortModel) => prev,
            },
            style: {
              base: (): PointStyleOpts => ({ color: '#2563eb' }),
              render: (opts: PointStyleOpts) =>
                new Style({
                  image: new CircleStyle({
                    radius: 7,
                    fill: new Fill({ color: opts.color }),
                    stroke: new Stroke({ color: '#ffffff', width: 2 }),
                  }),
                }),
            },
          },
        },
      ],
      baseLayers: {
        definitions: BASE_LAYER_DEFINITIONS,
        initial: 'osm',
      },
    },
    view: { centerLonLat: [18.65, 54.45], zoom: 10 },
  };

  onReady(ctx: MapContext): void {
    this.ctx = ctx;
    this.currentId = ctx.baseLayers!.current();
    ctx.baseLayers!.onChange((id) => (this.currentId = id));
    (ctx.layers['ports'] as VectorLayerApi<PortModel, Point>).setModels(PORTS);
  }

  select(id: string): void {
    this.ctx?.baseLayers?.set(id);
  }
}
```

- [ ] **Step 3: Шаблон и стили**

`map-base-layers.component.html`:

```html
<section class="map-container">
  <app-demo-header
    title="Переключение подложек"
    component="MapBaseLayersComponent"
    description="Секция baseLayers в MapSchema: библиотека владеет base-слоями, потребитель переключает их через ctx.baseLayers.set()."
    [features]="['MapSchema.baseLayers', 'ctx.baseLayers.set/current/onChange', 'составная подложка (OSM + seamark)']"
    [interactions]="['Переключить подложку кнопками слева']"
  />

  <div class="map-layout">
    <aside class="map-info">
      <div class="map-info__header">
        <h3>Подложка</h3>
      </div>

      <div class="control-group">
        <label class="control-label">Текущая: {{ currentId }}</label>
        <div class="control-buttons control-buttons--column">
          @for (option of options; track option.id) {
            <button
              type="button"
              class="btn"
              [class.btn--active]="option.id === currentId"
              (click)="select(option.id)"
            >
              {{ option.label }}
            </button>
          }
        </div>
      </div>

      <div class="map-info__hint">
        <p>Подложка всегда <strong>ниже</strong> векторных слоёв схемы: точки портов не моргают при переключении.</p>
        <p>«Морская» — составная подложка: фабрика возвращает два слоя (OSM + прозрачный seamark-оверлей).</p>
      </div>
    </aside>

    <mff-map-host class="map-canvas" [config]="mapConfig" (ready)="onReady($event)"></mff-map-host>
  </div>
</section>
```

`map-base-layers.component.scss`:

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

.control-buttons--column {
  flex-direction: column;
  align-items: stretch;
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

- [ ] **Step 4: Маршрут**

В `projects/demo/src/app/app.routes.ts` добавить в конец массива `routes` (после элемента `map-export-image`):

```typescript
  {
    path: 'map-base-layers',
    data: {
      title: 'Переключение подложек',
      component: 'MapBaseLayersComponent',
      description: 'Секция baseLayers в схеме: переключение подложек (OSM, топографическая, морская составная) через ctx.baseLayers.',
    },
    loadComponent: () =>
      import('./map-base-layers/map-base-layers.component').then(
        (m) => m.MapBaseLayersComponent,
      ),
  },
```

- [ ] **Step 5: Проверить сборку демо**

Run: `npx ng build demo --configuration production`
Expected: сборка успешна, без ошибок типов.

Опциональная ручная проверка: `npm run start:demo` → открыть `/map-base-layers`, переключить все три подложки (морская показывает seamark-значки у побережья), убедиться, что точки портов не исчезают при переключении.

- [ ] **Step 6: Commit**

```bash
git add projects/demo/src/app/map-base-layers projects/demo/src/app/app.routes.ts projects/demo/src/app/shared/map-host/map-host.component.ts
git commit -m "feat(demo): map-base-layers route with base layer switching"
```

---

### Task 6: Черновик changelog + финальная верификация

**Files:**
- Create: `docs/changelog/base-layers.md`

**Interfaces:**
- Consumes: публичный API из Task 1–4 (типы, поведение), демо из Task 5.
- Produces: feature-нарратив для будущего релизного changelog (формат `docs/changelog/map-export-image.md`). Версию не поднимать.

- [ ] **Step 1: Написать `docs/changelog/base-layers.md`**

```markdown
# Base layers: подложки карты (`MapSchema.baseLayers` + `ctx.baseLayers`)

## Что нового

В `MapSchema` добавлена необязательная секция **`baseLayers`**, а в `MapContext` —
API **`ctx.baseLayers`** (`set` / `current` / `onChange`). Библиотека берёт на себя
владение базовыми слоями (подложками) карты: создаёт стартовую подложку, атомарно
переключает их по запросу и гарантирует, что подложка всегда ниже векторных слоёв
схемы. Потребителю остаются определения источников (фабрики слоёв) и UI переключателя.

Раньше подложку приходилось жёстко зашивать в `new OlMap({ layers })` или руками
дергать `map.addLayer`/`map.removeLayer` мимо `LayerManager` — второй
несогласованный «менеджер слоёв» на той же карте.

## API

### Новые типы

```typescript
/** Нижняя граница диапазона zIndex, зарезервированного под base-слои. */
const BASE_LAYERS_ZINDEX_FLOOR = -1_000_000;

type BaseLayerDefinition = {
  /** Идентификатор подложки ('OSM', 'YA-SATS', ...). */
  id: string;
  /**
   * Фабрика слоёв подложки; вызывается при каждом переключении.
   * Массив — для составных подложек (гибрид = спутник + подписи).
   * Порядок в массиве = порядок отрисовки (первый — нижний).
   */
  create: () => Layer[];
};

interface BaseLayersApi {
  /** Сменить подложку (create-then-swap). Неизвестный id — no-op + warn. */
  set: (id: string) => void;
  /** id текущей подложки. */
  current: () => string;
  /** Подписка на смену; возвращает функцию отписки. */
  onChange: (cb: (id: string) => void) => Unsubscribe;
}
```

### Секция схемы

```typescript
const schema: MapSchema<typeof layers> = {
  layers,
  baseLayers: {
    definitions: [
      { id: 'OSM', create: () => [new TileLayer({ source: new OSM() })] },
      // составная подложка — фабрика возвращает несколько слоёв:
      { id: 'SEA', create: () => [osmLayer(), seamarkOverlay()] },
    ],
    initial: 'OSM',
  },
};
```

### Использование

```typescript
const ctx = layerManager.getContext();
ctx.baseLayers!.set('SEA');                     // из UI-кнопки
ctx.baseLayers!.current();                      // 'SEA'
const off = ctx.baseLayers!.onChange((id) => persist(id));
```

## Поведение

- **Подложка всегда ниже векторных слоёв схемы:** base-слои получают
  `zIndex = BASE_LAYERS_ZINDEX_FLOOR + i`; диапазон ниже `-1_000_000`
  зарезервирован библиотекой.
- **Create-then-swap:** при `set` новые слои создаются до снятия старых —
  исключение из фабрики не оставляет карту без подложки.
- **No-op без сюрпризов:** повторный `set` с текущим id — тишина; неизвестный id —
  `console.warn` без падения. Ошибки конфигурации (`initial` не найден, дубликаты
  id) — исключение при `LayerManager.create`.
- **`dispose()`** снимает base-слои вместе с остальным и чистит подписки.
- **Обратная совместимость:** без секции `baseLayers` поведение не меняется ни в
  чём, `ctx.baseLayers === undefined`.
- **`exportImage`** включает подложку в снимок; действует общее CORS-ограничение
  (источники тайлов должны быть CORS-доступны).

## Вне объёма

UI переключателя, персистентность выбора (localStorage), каталог источников
(URL-ы, регистрация проекций типа `EPSG:3395` через proj4 до создания карты),
погодные/прозрачные оверлеи поверх подложки — на стороне потребителя.

## Демо

Рабочий пример — демо **map-base-layers**
(`projects/demo/src/app/map-base-layers/`): переключение OSM / топографической /
морской составной подложки (OSM + seamark) кнопками; точки поверх не моргают.
```

- [ ] **Step 2: Финальная верификация**

Run: `npx ng test lib --watch=false --browsers=ChromeHeadless`
Expected: PASS — весь набор тестов библиотеки.

Run: `npx ng build lib`
Expected: сборка библиотеки успешна.

Run: `npx ng build demo --configuration production`
Expected: сборка демо успешна.

- [ ] **Step 3: Commit**

```bash
git add docs/changelog/base-layers.md
git commit -m "docs: base layers changelog draft"
```

---

## Соответствие тестов спеке (§ «Тесты»)

| Кейс спеки | Где в плане |
|---|---|
| 1. initial на карте, zIndex FLOOR+i, ниже векторных | Task 1 Step 1; Task 4 Step 1 (тест 1) |
| 2. initial отсутствует → throw | Task 1 Step 1 |
| 3. дубликаты id → throw | Task 1 Step 1 |
| 4. set: свап без пересоздания векторных | Task 2 Step 1; Task 4 Step 1 (тест 2) |
| 5. составная подложка: порядок, снятие обоих | Task 1 Step 1 (mount); Task 2 Step 1 (обратный свап) |
| 6. set с текущим id — no-op | Task 2 Step 1 |
| 7. неизвестный id — warn + no-op | Task 2 Step 1 |
| 8. onChange: смена/no-op/отписка/current внутри колбэка | Task 3 Step 1 |
| 9. исключение фабрики — карта на прежней подложке | Task 2 Step 1 |
| 10. dispose: слои сняты, set — no-op | Task 3 Step 1; Task 4 Step 1 (тест 1) |
| 11. без секции: ctx.baseLayers undefined, слоёв нет | Task 4 Step 1 (тест 3) |
| 12. вектор с отрицательным zIndex выше подложки | Task 4 Step 1 (тест 1, zIndex −5) |
