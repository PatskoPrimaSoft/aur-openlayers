# Секция `baseLayers` в `MapSchema` + API `ctx.baseLayers` — first-class управление подложками

- **Тип:** feature (новая опциональная секция схемы + новый опциональный API на `MapContext`)
- **Совместимость:** аддитивно для потребителей (без секции `baseLayers` поведение
  библиотеки не меняется ни в чём); минорный релиз
- **Дата:** 2026-07-06
- **Источник:** feature request команды locator-front (интеграция на их стороне:
  `docs/superpowers/specs/2026-07-06-map-host-tile-selector-design.md` в репо потребителя)

## Контекст и мотивация

Потребители создают карты через общий `MapHostComponent`, который жёстко зашивает
OSM-подложку в `new OlMap({ layers })` и затем отдаёт карту в
`LayerManager.create(map, schema)`. Нужно переключение подложек (OSM, Wikimapia, Яндекс,
Яндекс-спутник, Яндекс-гибрид, морская карта) — как на legacy-карте `/map`.

Технически потребитель может дергать `map.addLayer`/`map.removeLayer` вокруг работающего
`LayerManager` (контекст отдаёт `map: OlMap`), но это плохой путь:

1. **Владение слоями размывается.** `LayerManager` владеет слоями схемы и их порядком;
   параллельный ручной менеджмент tile-слоёв — второй несогласованный менеджер на той же
   карте. Инвариант «подложка ниже векторных» держится только на договорённости про
   zIndex, которую библиотека не гарантирует.
2. **Составные подложки.** Гибрид = спутник + подписи; морская = OSM + seamark-оверлей.
   Атомарная замена «пачки» base-слоёв без моргания векторных — механика уровня библиотеки.
3. **Каждый потребитель изобретает своё.** «Какая у карты подложка» — свойство самой
   карты, рядом с `centerOnAllLayers` и `batch`.

Библиотека уже владеет картой и её слоями — она же получает владение base-слоями.
Потребителю остаются **определения** источников (фабрики, URL, проекции) и UI.

То же исправляется в собственном демо: демо-`MapHostComponent` сейчас страдает той же
болезнью (жёсткий `new TileLayer({ source: new OSM() })` за флагом `osm?: boolean`).

## Цели

- Опциональная секция `baseLayers` в `MapSchema`: набор определений подложек + стартовая.
- API `ctx.baseLayers` (присутствует только при заданной секции, как `popupHost`):
  `set(id)` / `current()` / `onChange(cb)`.
- Гарантия порядка: base-слои всегда ниже векторных слоёв схемы (в пределах
  задокументированного диапазона zIndex — см. «Механика порядка»).
- Атомарная замена составных подложек по принципу create-then-swap.
- Очистка в `dispose()`.
- Демо-роут с переключателем подложек (конвенция проекта: новый сценарий → демо-роут).

## Не-цели (вне объёма)

- UI переключателя (кнопка, меню, i18n) — потребитель.
- Персистентность выбора (localStorage и т.п.) — потребитель.
- Каталог источников (URL-ы OSM/Яндекс/Wikimapia; регистрация проекции `EPSG:3395`
  через proj4 **до** создания карты) — потребитель.
- Погодные/прозрачные оверлеи поверх подложки — отдельный будущий запрос.
- Атрибуция/копирайты — на стороне источников `ol`, как сейчас.

## Решения по API (зафиксированы)

1. **Форма — секция схемы + `ctx.baseLayers`**, не поставляемый библиотекой
   `MapController`. Один источник правды (схема), прецедент опционального API на
   контексте уже есть (`popupHost?`), потребителю не нужно держать лишний объект.
   Контроллер-обёртку потребитель при желании пишет сам поверх `ctx.baseLayers`.
2. **`id: string`, без генериков.** `MapContext` не генерик (`layers: Record<string, …>`),
   литеральная типизация id расползлась бы вторым тип-параметром по `MapSchema`,
   `LayerManager` и обёрткам потребителей. Прецедент: `FeatureStyleState = string`.
3. **`create: () => Layer[]`, не `TileLayer[]`.** `TileLayer` (ol/layer/Tile) — один
   конкретный класс: мимо него пролетают `WebGLTileLayer`, `VectorTileLayer` (векторные
   тайлы), `ImageLayer` + `ImageWMS` (WMS-подложки). Движку достаточно контракта
   `Layer` (`setZIndex`, add/remove); типичный случай (XYZ-тайлы) фиксируется в JSDoc.
4. **Неизвестный `id` в `set()` → no-op + `console.warn`.** `set` дёргается из UI в
   рантайме (в т.ч. с устаревшим id из localStorage) — ронять приложение не стоит.
   Ошибки **конфигурации** (`initial` не найден, дубликаты id) — наоборот, throw при
   `create`: программная ошибка потребителя, падаем громко и рано.
5. **`onChange` остаётся.** Переключать могут программный код и несколько виджетов;
   подписка — единственный канал синхронизации, стоит дёшево. Колбэк получает только
   `id` (prev потребитель знает сам), возврат — библиотечный `Unsubscribe`.
6. **Именованный экспортируемый интерфейс `BaseLayersApi`** (паттерн `PopupHostApi`) —
   потребитель ссылается на тип в своих сервисах.

## Публичный API

Файл: `projects/lib/src/lib/map-framework/public/types.ts`. Экспорт автоматический:
`public/types.ts` → `index.ts` (`export * from './public/types'`) → `public-api.ts`
(**`public-api.ts` не трогаем**).

```typescript
import type Layer from 'ol/layer/Layer';

/**
 * Нижняя граница диапазона zIndex, зарезервированного под base-слои.
 * Base-слои получают zIndex = BASE_LAYERS_ZINDEX_FLOOR + i (i — индекс внутри
 * подложки). Гарантия «подложка ниже векторных слоёв» действует, пока потребитель
 * не назначает векторным слоям zIndex ниже этой границы.
 */
export const BASE_LAYERS_ZINDEX_FLOOR = -1_000_000;

/**
 * Определение одной подложки (base layer) карты.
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

В `MapSchema` добавляется секция:

```typescript
export interface MapSchema<Layers extends readonly VectorLayerDescriptor<any, any, any, any>[]> {
  layers: Layers;
  options?: { /* как сейчас */ };

  /**
   * Базовые слои (подложки) карты. Если секция задана, библиотека владеет
   * base-слоями: создаёт initial при инициализации и атомарно заменяет их при
   * ctx.baseLayers.set(). Если НЕ задана — поведение как сейчас (библиотека
   * base-слои не трогает), ctx.baseLayers === undefined.
   */
  baseLayers?: {
    definitions: readonly BaseLayerDefinition[];
    /** id стартовой подложки; обязан присутствовать в definitions. */
    initial: string;
  };
}
```

В `MapContext` добавляется поле (опционально, как `popupHost`):

```typescript
export type MapContext = {
  // ... как сейчас
  /** Управление подложками. Присутствует ТОЛЬКО при заданной секции baseLayers. */
  baseLayers?: BaseLayersApi;
};
```

Пример использования потребителем:

```typescript
const map = new OlMap({ target, view });           // без layers
const schema: MapSchema<typeof layers> = {
  layers,
  baseLayers: {
    definitions: tileCatalog.definitions(),        // каталог потребителя
    initial: tileService.current(),                // из localStorage потребителя
  },
};
const manager = LayerManager.create(map, schema);
const ctx = manager.getContext();

ctx.baseLayers!.set('YA-SATS');                    // из UI-кнопки
ctx.baseLayers!.current();                         // 'YA-SATS'
const off = ctx.baseLayers!.onChange((id) => persist(id));
```

## Механика порядка «подложка ниже векторных»

Абсолютной гарантии «при любых zIndex» не существует (векторному слою можно назначить
`-Infinity`), поэтому контракт честный и задокументированный:

- Каждый base-слой получает `zIndex = BASE_LAYERS_ZINDEX_FLOOR + i`, где
  `BASE_LAYERS_ZINDEX_FLOOR = -1_000_000`, `i` — индекс слоя внутри подложки.
  Внутренний порядок составной подложки детерминирован и не зависит от тонкостей
  stable-sort в OL (в отличие от варианта «всем `-Infinity`» — отклонён).
- Динамический пересчёт `min(vector zIndex) - 1` отклонён: реагирует на рантайм-
  `setZIndex` только с подпиской, сложность не окупается.
- JSDoc-контракт: подложка гарантированно ниже векторных слоёв схемы, пока потребитель
  не назначает векторным слоям `zIndex < BASE_LAYERS_ZINDEX_FLOOR`. Диапазон ниже
  границы зарезервирован библиотекой.

## Архитектура

Логика — в новом модуле `runtime/base-layers.ts` (класс `BaseLayersManager`), по образцу
`PopupHost`: `LayerManager` не раздувается, модуль тестируется изолированно.

```typescript
// runtime/base-layers.ts (эскиз)
export class BaseLayersManager implements BaseLayersApi {
  private readonly defs = new Map<string, BaseLayerDefinition>();
  private layers: Layer[] = [];
  private currentId: string;
  private readonly subscribers = new Set<(id: string) => void>();
  private disposed = false;

  constructor(private readonly map: OlMap, config: NonNullable<MapSchema<any>['baseLayers']>) {
    // валидация: дубликаты id → throw; initial не найден → throw
    // создание initial: mount(defs.get(config.initial))
  }

  set(id: string): void {
    if (this.disposed || id === this.currentId) return;
    const def = this.defs.get(id);
    if (!def) { console.warn(`[baseLayers] unknown id "${id}"`); return; }
    const next = def.create();                    // бросила — карта не тронута
    this.layers.forEach((l) => this.map.removeLayer(l));
    next.forEach((l, i) => { l.setZIndex(BASE_LAYERS_ZINDEX_FLOOR + i); this.map.addLayer(l); });
    this.layers = next;
    this.currentId = id;
    this.subscribers.forEach((cb) => cb(id));
  }

  current(): string { return this.currentId; }
  onChange(cb: (id: string) => void): Unsubscribe { /* Set + отписка; после dispose — пустая отписка */ }
  dispose(): void { /* снять слои, очистить подписчиков, disposed = true */ }
}
```

Подключение в `LayerManager` (конструктор):

```typescript
const baseLayers = schema.baseLayers ? new BaseLayersManager(map, schema.baseLayers) : undefined;
// ... до создания векторных слоёв (подложка появляется первой)
const ctx = createMapContext(this.map, this.apis, popupHost, scheduler, baseLayers);
```

`createMapContext` получает пятый опциональный параметр и кладёт его в поле `baseLayers`
контекста. `LayerManager.dispose()` дополняется `this.baseLayers?.dispose()`.

Интеракции не затрагиваются: base-слои не участвуют в hit-test (он работает по векторным
слоям схемы), `projects/lib/docs/contract.md` не меняется.

## Поведение (спецификация)

1. **Инициализация.** При `LayerManager.create` с заданной секцией:
   - дубликаты `id` в `definitions` → throw;
   - `initial` отсутствует в `definitions` → throw (покрывает и пустой `definitions`);
   - слои `initial` создаются и добавляются на карту до векторных слоёв схемы,
     с `zIndex = FLOOR + i`.
2. **`set(id)`** — синхронный:
   - неизвестный `id` → `console.warn` + no-op; текущий `id` → тихий no-op
     (слои не пересоздаются, `onChange` не зовётся);
   - иначе create-then-swap: сначала `def.create()` (исключение пропагируется наружу,
     карта не тронута: старые слои на месте, `current()` прежний, `onChange` не зовётся);
     после успешного создания старые слои снимаются, новые добавляются с
     `zIndex = FLOOR + i`;
   - обновляется `current`, затем синхронно зовутся колбэки `onChange(id)`.
     Весь свап в одном тике: OL рендерит на следующем кадре, векторные слои
     не пересоздаются и не моргают.
3. **`dispose()`.** Base-слои снимаются с карты, подписчики очищаются. После dispose:
   `set` — тихий no-op; `onChange` — не регистрирует, возвращает пустую отписку;
   `current()` — последний id (безвредно).
4. **Обратная совместимость.** Без секции `baseLayers`: поведение библиотеки не меняется
   ни в чём, `ctx.baseLayers === undefined`, библиотека не добавляет ни одного слоя.
5. **`exportImage`.** Подложка попадает в снимок автоматически (композит по canvas'ам
   вьюпорта). Задокументированное CORS-ограничение `exportImage` (tainted canvas)
   распространяется и на источники подложек — источники должны быть CORS-доступны.

## Краевые случаи и обработка ошибок

- **Ошибка конфигурации против рантайм-вызова:** конфигурация (`initial`, дубликаты) —
  throw при `create`; рантайм (`set` с чужим id) — warn + no-op. Разные каналы намеренно.
- **Фабрика бросила при `set`:** исключение долетает до вызывающего, карта остаётся на
  прежней подложке (create-then-swap).
- **Фабрика бросила при инициализации:** исключение долетает из `LayerManager.create`
  (эквивалент ошибки конфигурации — падаем громко).
- **`set` изнутри колбэка `onChange`:** не запрещаем; повторный `set` с тем же id —
  no-op, рекурсия обрывается естественно. Специальной защиты в v1 не строим.
- **Векторный слой с отрицательным zIndex** (например, `-5`): всё равно выше подложки —
  floor на 6 порядков ниже любых практических значений.

## Тесты

Файл: `projects/lib/src/lib/map-framework/runtime/base-layers.spec.ts` (Jasmine/Karma,
реальный `Map` без рендера — по образцу существующих спеков runtime).

1. `create` с `baseLayers`: слои `initial` на карте, `zIndex = FLOOR + i`, ниже векторных.
2. `initial` отсутствует в `definitions` → throw при `create`.
3. Дубликаты `id` в `definitions` → throw при `create`.
4. `set(id)`: старые base-слои удалены, новые добавлены; векторные слои не пересозданы
   (те же инстансы) и остаются выше подложки.
5. Составная подложка (фабрика вернула 2 слоя): оба на карте, порядок `FLOOR+0`/`FLOOR+1`;
   при переключении удаляются оба.
6. `set` с текущим id — no-op (те же инстансы слоёв, `onChange` не звался).
7. Неизвестный id — no-op + `console.warn` (spy).
8. `onChange`: зовётся с новым id после смены; внутри колбэка `current()` — новый id;
   не зовётся на no-op; отписка работает.
9. Исключение из фабрики при `set`: пропагируется, старые слои на месте, `current`
   прежний, `onChange` не звался.
10. `dispose`: base-слои сняты с карты; `set` после dispose — no-op; подписчики очищены.
11. Схема **без** `baseLayers`: `ctx.baseLayers === undefined`, библиотека не добавила
    ни одного слоя (обратная совместимость).
12. Векторный слой с отрицательным `zIndex` (например, `-5`) всё равно упорядочивается
    выше подложки: zIndex каждого base-слоя строго меньше zIndex векторного.

## Демо (`map-base-layers`)

Отдельный standalone-компонент по образцу существующих демо:

- Каталог `projects/demo/src/app/map-base-layers/` (`*.component.ts/.html/.scss`).
- Три подложки: `OSM`, `OpenTopoMap`, `Море` = OSM + OpenSeaMap seamark (составная —
  демонстрирует фабрику с двумя слоями). Все источники бесплатные, без ключей.
- Кнопки переключения; индикация текущей подложки через `ctx.baseLayers.onChange`.
- Поверх — простой векторный слой (точки/линия): видно, что векторные фичи не моргают
  при свапе и всегда выше подложки.
- Маршрут в `projects/demo/src/app/app.routes.ts` с `data.title`/`component`/`description`
  (попадёт в индекс автоматически).

Демо-`MapHostComponent`: если в `config.schema.baseLayers` секция задана — жёсткий OSM
не добавляется (флаг `osm` игнорируется); сам флаг остаётся для существующих роутов.

## Чейнджлог

По конвенции репозитория (skill `writing-changelog`): feature-нарратив
`docs/changelog/base-layers.md`; запись в `changelog/` — при бампе версии
`projects/lib/package.json` (минорный). Конкретику оформит план реализации.

## Затрагиваемые файлы

**Создаются:**

- `projects/lib/src/lib/map-framework/runtime/base-layers.ts`
- `projects/lib/src/lib/map-framework/runtime/base-layers.spec.ts`
- `projects/demo/src/app/map-base-layers/map-base-layers.component.ts`
- `projects/demo/src/app/map-base-layers/map-base-layers.component.html`
- `projects/demo/src/app/map-base-layers/map-base-layers.component.scss`
- `docs/changelog/base-layers.md`

**Изменяются:**

- `projects/lib/src/lib/map-framework/public/types.ts` — `BASE_LAYERS_ZINDEX_FLOOR`,
  `BaseLayerDefinition`, `BaseLayersApi`, секция `baseLayers` в `MapSchema`, поле
  `baseLayers` в `MapContext`.
- `projects/lib/src/lib/map-framework/runtime/layer-manager.ts` — создание
  `BaseLayersManager`, прокидывание в контекст, `dispose`.
- `projects/lib/src/lib/map-framework/runtime/map-context.ts` — пятый опциональный
  параметр `baseLayers`.
- `projects/demo/src/app/shared/map-host/map-host.component.ts` — не добавлять OSM при
  заданной `schema.baseLayers`.
- `projects/demo/src/app/app.routes.ts` — маршрут демо.

## Совместимость и версионирование

- Аддитивно: новая секция опциональна, без неё ни одно существующее поведение не
  меняется; `ctx.baseLayers` — опциональное поле (паттерн `popupHost`).
- Минорный релиз `19.6.x → 19.7.0` (новая возможность).

## Открытые вопросы

Нет — все решения зафиксированы: форма API (секция схемы + `ctx.baseLayers`, не
контроллер), `id: string` без генериков, `create: () => Layer[]` (не `TileLayer`),
неизвестный id в `set` → warn + no-op, конфигурационные ошибки → throw при `create`,
механика порядка через `BASE_LAYERS_ZINDEX_FLOOR`, демо в объёме.
