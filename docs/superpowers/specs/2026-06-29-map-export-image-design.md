# Метод `exportImage` — снимок текущего вида карты в растр

- **Тип:** feature (новый first-class метод на `MapContext`)
- **Совместимость:** аддитивно для потребителей (метод вызывается, а не реализуется);
  минорный релиз
- **Дата:** 2026-06-29
- **Источник:** feature request команды locator-front

## Контекст и мотивация

В диалоге карты потребителю нужна печать содержимого на лист A4 (заголовок + таблица +
график + **карта**). Для печати карты нужен чёткий **растровый снимок текущего вида**
заданного пиксельного размера (под печатный бокс), который кладётся как `<img>` в
печатный документ.

Сейчас (на до-`aur-openlayers` карте) это собрано вручную поверх библиотеки и подход
проблемный:

1. **`document.querySelectorAll('.ol-layer canvas')`** выбирает canvas'ы по **всему
   документу**. Когда карта-диалог открыта поверх основной карты страницы, в композит
   попадают canvas'ы чужой карты. На стороне потребителя это чисто неустранимо — нет
   надёжного способа ограничить выборку только нужной картой.
2. Потребитель сам пляшет вокруг асинхронного рендера: запоминает size/resolution/extent,
   делает `setSize` + `view.fit`, ждёт `rendercomplete`, композитит, затем
   восстанавливает. Логика хрупкая, дублируется, легко ломается.
3. Не учитывается per-canvas `transform`/`opacity` слоёв OL — на нестандартных видах
   композит «съезжает».

Концептуально «снять текущий вид в картинку» — операция самой карты: библиотека владеет
`OlMap` и его `viewport`, поэтому именно она может корректно ограничить композит **своими**
слоями и инкапсулировать цикл resize→rendercomplete→restore. Логично сделать это
first-class методом `MapContext`, рядом с `centerOnAllLayers`/`batch`.

`MapContext` отдаёт наружу `map: OlMap`, но экспорта нет — потребитель вынужден лезть в DOM
и внутренности OL без возможности ограничить выборку конкретной картой. Ровно это
библиотека закрывает одной операцией.

## Цели

- Асинхронный `ctx.exportImage(options): Promise<string>` (dataURL), снимающий текущий вид
  **этой** карты в растр целевого пиксельного размера.
- **Composite scoped к своей карте:** только canvas'ы `map.getViewport()`, не `document`
  (устраняет баг захвата чужих карт — главная причина выносить фичу в библиотеку).
- **Инкапсулированный async-цикл:** resize → fit → ожидание `rendercomplete` → композит →
  восстановление size/resolution/center. Потребитель просто `await`-ит.
- **Корректный per-canvas `transform`/`opacity`** по образцу официального примера экспорта
  OpenLayers — точный композит на любом виде.
- **Сериализация параллельных вызовов** (общий мутируемый `map`).

## Решения по API (зафиксированы)

1. **Размер вывода = ровно `size`.** Результат всегда равен запрошенному `size` на любой
   машине (детерминированно; совпадает с DPI-расчётом печатного бокса у потребителя и с
   тестом на размер). Это поведение официального примера OL: офскрин создаётся под печатный
   пиксельный размер, а high-DPR backing слоёв ужимается в него через per-canvas матрицу
   `style.transform` — резкость не теряется (на retina OL грузит более плотные тайлы, и они
   качественно даунскейлятся). Множитель `× devicePixelRatio` **не** применяется (он сделал
   бы вывод недетерминированным между машинами/CI). `pixelRatio` сейчас не вводим — шов под
   него оставлен (см. «Не-цели»).
2. **Возврат — `Promise<string>` (dataURL).** Соответствует сценарию потребителя
   (`img.src = dataUrl`) и домашнему стилю (геттеры возвращают значение напрямую). `width`/
   `height` в ответе избыточны: при «ровно `size`» вызывающий их уже знает.
3. **Реентерабельность — очередь/сериализация.** Параллельные вызовы выполняются по
   очереди; вызовы с разными опциями каждый получают свой корректный результат.
4. **Demo — да, минимальная** страница (без A4/печати).

## Публичный API

Файл: `projects/lib/src/lib/map-framework/public/types.ts` (рядом с типом `MapContext`).

```typescript
/**
 * Опции экспорта текущего вида карты в растр.
 */
export type MapExportImageOptions = {
  /**
   * Целевой пиксельный размер результата [width, height].
   * Это и есть размер итогового изображения; OL рендерит карту под него
   * (реальное разрешение, не апскейл экранного canvas).
   */
  size: [width: number, height: number];

  /** Формат вывода. По умолчанию 'image/png'. */
  format?: 'image/png' | 'image/jpeg';

  /** Качество JPEG 0..1 (игнорируется для png). По умолчанию 0.92. */
  quality?: number;

  /**
   * Фон, заливается ПОД слоями. Нужен для jpeg (нет альфы) и чтобы прозрачные
   * зазоры не давали чёрный фон. По умолчанию: не заливать (прозрачный для png).
   */
  background?: string;

  /**
   * Какую область рендерить:
   *  - 'currentExtent' (по умолчанию): текущий экстент вписывается (`view.fit`)
   *    в целевой размер — соотношение сторон адаптируется под бокс;
   *  - 'currentResolution': сохраняются текущие resolution и center
   *    (видимая область растёт/сжимается вслед за size).
   */
  fit?: 'currentExtent' | 'currentResolution';
};

export type MapContext = {
  map: OlMap;
  layers: Record<string, VectorLayerApi<any, any>>;
  popupHost?: PopupHostApi;
  batch: (fn: () => void, options?: BatchOptions) => void;
  centerOnAllLayers: (opts?: ViewFitOptions) => void;
  centerOnLayers: (layerIds: ReadonlyArray<string>, opts?: ViewFitOptions) => void;

  /**
   * Снять текущий вид ЭТОЙ карты в растровое изображение целевого размера.
   * Композит ограничен canvas'ами собственного `map.getViewport()`.
   * Внутри: resize → fit → ожидание rendercomplete → композит → restore.
   * Параллельные вызовы сериализуются.
   * @returns Promise<dataURL>
   */
  exportImage: (options: MapExportImageOptions) => Promise<string>; // NEW
};
```

Тип экспортируется автоматически: `public/types.ts` → `index.ts` (`export * from './public/types'`)
→ `public-api.ts`. **`public-api.ts` не трогаем.**

`exportImage` — **обязательное** поле (как `centerOnAllLayers`). Единственная точка
конструирования `MapContext` — `createMapContext`; перед реализацией grep'ом подтвердить,
что других объект-литералов `MapContext` нет (ожидается — нет; тесты используют
`createMapContext(map, {})`, получая полный объект).

## Архитектура (Approach B — выделенный модуль)

Логика выносится в новый каталог `runtime/export/`; `createMapContext` делегирует. Это
держит фабрику крошечной, изолирует async+canvas+очередь и — главное — даёт **чистую**
функцию композита, тестируемую без рендера OL (детерминированный scoping-тест без флака).

### Структура файлов

| Файл | Что |
|---|---|
| `runtime/export/composite-viewport.ts` | чистая функция композита |
| `runtime/export/composite-viewport.spec.ts` | тесты композита (без рендера) |
| `runtime/export/export-image.ts` | оркестратор + очередь |
| `runtime/export/export-image.spec.ts` | тесты оркестратора (мок `map`) + smoke |

### `compositeViewport` (чистая функция)

Файл: `runtime/export/composite-viewport.ts`. Логика официального примера OL, scoped к
**переданному** `viewport`:

```typescript
export type CompositeOptions = { background?: string };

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
    ctx.fillRect(0, 0, width, height);      // фон ПОД слоями
  }

  const canvases = viewport.querySelectorAll<HTMLCanvasElement>(
    '.ol-layer canvas, canvas.ol-layer',
  );
  canvases.forEach((canvas) => {
    if (canvas.width === 0) return;          // пропуск пустых
    const parent = canvas.parentNode as HTMLElement | null;

    const opacity = parent?.style.opacity || canvas.style.opacity;
    ctx.globalAlpha = opacity === '' ? 1 : Number(opacity);

    const transform = canvas.style.transform;
    const match = transform && transform.match(/^matrix\(([^)]+)\)$/);
    const matrix = match
      ? match[1].split(',').map(Number)
      : [
          (parseFloat(canvas.style.width) || canvas.width) / canvas.width, 0, 0,
          (parseFloat(canvas.style.height) || canvas.height) / canvas.height, 0, 0,
        ];
    ctx.setTransform(matrix[0], matrix[1], matrix[2], matrix[3], matrix[4], matrix[5]);

    const bgColor = parent?.style.backgroundColor;  // фон слоя OL, если задан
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

Матрица `style.transform` (масштаб `1/devicePixelRatio` в типичном случае) ужимает
high-DPR backing слоя в `size` — поэтому при «ровно `size`» резкость сохраняется.

### `createExportImage` (оркестратор + очередь)

Файл: `runtime/export/export-image.ts`. Состояние очереди — в замыкании, без классов:

```typescript
import type OlMap from 'ol/Map';
import type { MapExportImageOptions } from '../../public/types';
import { compositeViewport } from './composite-viewport';

export function createExportImage(
  map: OlMap,
): (options: MapExportImageOptions) => Promise<string> {
  let tail: Promise<unknown> = Promise.resolve();

  const doExport = async (options: MapExportImageOptions): Promise<string> => {
    const view = map.getView();
    const size0 = map.getSize();
    if (!size0) throw new Error('exportImage: map has no size yet');
    const resolution0 = view.getResolution();
    const center0 = view.getCenter();
    const extent0 = view.calculateExtent(size0);

    const { size, format = 'image/png', quality = 0.92, background, fit = 'currentExtent' } = options;

    try {
      const rendered = new Promise<void>((resolve) =>
        map.once('rendercomplete', () => resolve()),  // подписка ДО мутаций
      );
      map.setSize(size);
      if (fit === 'currentExtent') {
        view.fit(extent0, { size });                  // тот же экстент, без padding/анимации
      } else {
        if (resolution0 != null) view.setResolution(resolution0);
        if (center0) view.setCenter(center0);
      }
      map.render();                                   // гарантия события даже при size===size0
      await rendered;

      const canvas = compositeViewport(map.getViewport(), size, { background });
      return canvas.toDataURL(format, quality);
    } finally {
      map.setSize(size0);                             // restore — всегда
      if (resolution0 != null) view.setResolution(resolution0);
      if (center0) view.setCenter(center0);
      map.render();
    }
  };

  return (options) => {
    const run = tail.then(() => doExport(options));   // сериализация
    tail = run.catch(() => {});                       // очередь переживает ошибку
    return run;
  };
}
```

### Подключение в `map-context.ts`

```typescript
import { createExportImage } from './export/export-image';

export const createMapContext = (map, layers, popupHost?, scheduler = new FlushScheduler()) => {
  const exportImage = createExportImage(map);
  return {
    map, layers, popupHost,
    batch: (fn, options) => scheduler.batch(fn, options),
    centerOnAllLayers: (opts) => { /* ... */ },
    centerOnLayers: (layerIds, opts) => { /* ... */ },
    exportImage,                                       // NEW
  };
};
```

## Краевые случаи и обработка ошибок

- **restore всегда** (`try/finally`): экранная карта не «уезжает» при сбое экспорта.
- **`rendercomplete` не повиснет:** `map.render()` после `setSize`/`fit` форсирует кадр даже
  если `size === size0` и экстент не изменился.
- **Инвариант очереди + `once`:** в `doExport` подписка `map.once('rendercomplete')` и
  последующие `setSize`/`fit`/`render` выполняются **синхронно** (никаких `await` до
  подписки). Это гарантирует, что подписка следующего экспорта встаёт до ближайшего кадра, а
  restore-`render()` предыдущего экспорта коалесцируется с print-`render()` следующего в один
  кадр на нужном размере — следующий экспорт не поймает `rendercomplete` от чужого restore.
- **`ResizeObserver`/`updateSize` потребителя** (есть в demo `map-host`): во время экспорта
  DOM-контейнер не меняется → observer от наших действий не срабатывает. Если пользователь
  ресайзит окно посреди async-ожидания — restore выставит `size0`, а следующий `updateSize`
  самоисцелит. Известный edge; в v1 под него не инженерим.
- **`size0 === undefined`** (карта ещё не отрисована): reject с понятной ошибкой; restore не
  выполняется (guard до `try`).
- **Пустая карта / без слоёв:** результат размера `size` (с `background`, если задан, иначе
  прозрачный).
- **HTML-оверлеи/попапы/контролы** (zoom-кнопки, popup-host) — не `.ol-layer canvas`, в
  снимок не попадают (как и требуется для печати карты).
- **Новое обязательное поле в `MapContext`:** grep перед реализацией; ожидается, что
  `createMapContext` — единственная точка конструирования.

## Тесты

### `composite-viewport.spec.ts` (без рендера OL, детерминированно)

`viewport` строится как `div` с дочерними `.ol-layer canvas` (синтетические canvas с
заданными `style.transform`/`opacity`/`width`). Кейсы:

1. **Scoping (headline):** два независимых `viewport`-div'а, каждый со своим canvas;
   `compositeViewport(targetViewport, …)` рисует **только** canvas целевого; пиксели
   чужого отсутствуют. Это ключевой кейс, ради которого фича в библиотеке.
2. **Размер результата** = `size` (`out.width/height`).
3. **`background`** залит под слоями (пиксель фона там, где нет слоя; для jpeg-сценария —
   белый, не чёрный).
4. **`opacity`** родителя применяется (`globalAlpha`).
5. **`transform`** применяется (матрица из `style.transform` позиционирует отрисовку).
6. **Пропуск** canvas с `width === 0`.
7. **Пустой viewport** (нет `.ol-layer canvas`) → canvas размера `size` (с фоном/прозрачный).

### `export-image.spec.ts` (мок `map`, детерминированно)

Мок `OlMap` с `getView()`, `getSize()`, `setSize`, `once`, `render`, `getViewport()`
(возвращает синтетический viewport). Кейсы:

1. **Резолв dataURL** корректного формата (`data:image/png`/`data:image/jpeg`).
2. **snapshot/restore:** после экспорта `getSize`/`resolution`/`center` восстановлены к
   исходным (экранный вид не «уехал»).
3. **`fit:'currentExtent'`** зовёт `view.fit(extent0, { size })`; **`fit:'currentResolution'`**
   сохраняет resolution/center (без `fit`).
4. **Очередь:** два параллельных вызова сериализуются (второй `doExport` стартует после
   завершения первого; оба резолвятся; нет переплетения мутаций `map`).
5. **rendercomplete-safety:** при `size === size0` экспорт всё равно резолвится (форс-рендер).
6. **`size0 === undefined`** → reject с ошибкой, restore не вызван.

### Smoke (1 тест, реальный `Map`)

Реальный `Map` с vector-слоем, `target` в `document.body`, прогон через реальный рендер
(`renderSync`/`rendercomplete`): `exportImage({ size })` резолвит непустой dataURL нужного
размера. Подтверждает связку с настоящим OL.

## Демо (`map-export-image`)

Отдельный standalone-компонент по образцу `map-line-start-finish`:

- Каталог `projects/demo/src/app/map-export-image/` (`*.component.ts/.html/.scss`).
- Карта (OSM + линия/точки) через `MapHostComponent`; в `onReady` сохраняем `ctx`.
- Кнопка «Снять текущий вид» → `ctx.exportImage({ size: [...], format: 'image/jpeg',
  background: '#ffffff' })` → результат в `<img [src]>` + ссылка «Скачать» (`<a download>`).
- Без A4-макета/печати.
- Маршрут в `projects/demo/src/app/app.routes.ts` с `data.title`/`component`/`description` —
  попадёт в индекс автоматически (`demo-index` data-driven).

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

## Чейнджлог

По конвенции репозитория (skill `writing-changelog`): feature-нарратив
`docs/changelog/map-export-image.md` (в стиле `docs/changelog/line-decorations-*.md`) и/или
запись в `changelog/`. Версия — минорный bump при релизе. Конкретику оформит план реализации.

## Затрагиваемые файлы

**Создаются:**

- `projects/lib/src/lib/map-framework/runtime/export/composite-viewport.ts`
- `projects/lib/src/lib/map-framework/runtime/export/composite-viewport.spec.ts`
- `projects/lib/src/lib/map-framework/runtime/export/export-image.ts`
- `projects/lib/src/lib/map-framework/runtime/export/export-image.spec.ts`
- `projects/demo/src/app/map-export-image/map-export-image.component.ts`
- `projects/demo/src/app/map-export-image/map-export-image.component.html`
- `projects/demo/src/app/map-export-image/map-export-image.component.scss`
- `docs/changelog/map-export-image.md`

**Изменяются:**

- `projects/lib/src/lib/map-framework/public/types.ts` — `MapExportImageOptions` + поле
  `exportImage` в `MapContext`.
- `projects/lib/src/lib/map-framework/runtime/map-context.ts` — импорт `createExportImage`,
  поле `exportImage` в фабрике.
- `projects/demo/src/app/app.routes.ts` — маршрут демо.

## Совместимость и версионирование

- Аддитивно для потребителей: новый метод вызывается, существующее поведение не меняется.
  Единственная точка конструирования `MapContext` обновляется синхронно.
- Минорный релиз.

## Открытые вопросы

Нет — все решения зафиксированы: размер вывода = ровно `size` (без `pixelRatio`); возврат —
`Promise<string>` dataURL; реентерабельность — очередь/сериализация; Approach B
(выделенный модуль `runtime/export/`); минимальная demo-страница.
