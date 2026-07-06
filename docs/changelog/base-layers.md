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
- **`exportImage`** включает подложку в снимок (композит по canvas'ам вьюпорта).

## Вне объёма

UI переключателя, персистентность выбора (localStorage), каталог источников
(URL-ы, регистрация проекций типа `EPSG:3395` через proj4 до создания карты),
погодные/прозрачные оверлеи поверх подложки — на стороне потребителя.

## Ограничения

- **CORS-доступные источники тайлов.** Ограничение `exportImage` (tainted canvas →
  `SecurityError` в `toDataURL`) распространяется и на источники подложек: тайловый
  сервер должен возвращать `Access-Control-Allow-Origin`, либо используйте
  векторные слои.

## Демо

Рабочий пример — демо **map-base-layers**
(`projects/demo/src/app/map-base-layers/`): переключение OSM / топографической /
морской составной подложки (OSM + seamark) кнопками; точки поверх не моргают.
