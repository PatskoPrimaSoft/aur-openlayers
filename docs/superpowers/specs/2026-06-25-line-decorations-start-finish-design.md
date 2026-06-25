# Декорация `startFinish` — маркеры старта/финиша LineString

- **Тип:** enhancement
- **Совместимость:** аддитивно, минорный релиз (новое опциональное поле, ничего не ломает)
- **Дата:** 2026-06-25

## Контекст и мотивация

`LineDecorations` сейчас поддерживает `arrows` (стрелки направления) и `buffer`
(буферный коридор). Частый сценарий для треков/маршрутов — маркер в начало и конец
линии (старт/финиш).

Сейчас это решается на стороне приложения двумя неудобными способами:

1. Отдельными icon-point-слоями на каждого потребителя — дублируется, легко
   рассинхронить с линией при drag/editing.
2. Массивом `Style[]` из `feature.style.render` с geometry-функциями — смешивает
   маркеры-аннотации с базовым стилем линии и не даёт управлять z-index независимо.

Нужна первоклассная декорация в духе `arrows`/`buffer`: библиотека остаётся
asset-agnostic (иконку `new Icon({ src })` собирает вызывающая сторона), сама
синхронизация маркеров с геометрией линии — на стороне библиотеки.

## Цели

- Декларативное поле `startFinish` в `LineDecorations`, конфигурируемое готовыми
  OL `Style` (как `buffer.style`).
- Автоматическая синхронизация позиций маркеров с геометрией линии (drag, editing,
  смена моделей), как у `arrows`/`buffer`.
- Корректная обработка вырожденного случая (линия схлопнута в точку / замкнутый
  трек, где старт совпадает с финишем) — один маркер вместо наложения двух.
- Asset-agnostic: никаких иконок/цветов в библиотеке.

## Не-цели (YAGNI)

- Ротация/масштабирование маркеров по bearing линии или зуму. `style` — обычный
  `Style | Style[]`, а не функция (в отличие от `arrows`). Иконки OL и так
  экранно-фиксированного размера. Можно добавить позже неразрушающе.
- Маркеры на каждой суб-линии `MultiLineString` (см. «Семантика»).
- Промежуточные/waypoint-маркеры — это отдельная декорация при необходимости.

## Публичный API

Файл: `projects/lib/src/lib/map-framework/public/types.ts`

```typescript
import type Style from 'ol/style/Style';

/** Маркеры в концах LineString. Все поля опциональны. */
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

export type LineDecorations = {
  arrows?: ArrowDecoration;
  buffer?: BufferDecoration;
  startFinish?: StartFinishDecoration; // NEW
};
```

`StartFinishDecoration` экспортируется из публичного API там же, где `ArrowDecoration`
и `BufferDecoration` (через `public/types.ts` → `index.ts` → `public-api.ts`).

## Семантика

Для **каждой фичи** в родительском source, чья геометрия — `LineString` или
`MultiLineString`:

1. `first = geom.getFirstCoordinate()`, `last = geom.getLastCoordinate()`.
   - Для `MultiLineString` это первая координата первой суб-линии и последняя
     координата последней суб-линии — то есть **один старт и один финиш на всю
     геометрию** (per-feature семантика, а не per-sub-line).
2. **Проверка вырожденности:** `first[0] === last[0] && first[1] === last[1]`
   (точное равенство координат, как в формулировке «first == last»):
   - рисуем **одну** точку в `first` со стилем `collapsed ?? start ?? finish`;
   - если ни одно из трёх полей не задано — для этой фичи ничего не рисуем.
3. **Обычный случай** (first ≠ last):
   - точка в `first` со стилем `start` (если задан);
   - точка в `last` со стилем `finish` (если задан);
   - любой из них может отсутствовать независимо.

### Поддерживаемые геометрии

- `LineString` — старт в первой координате, финиш в последней.
- `MultiLineString` — старт в `getFirstCoordinate()`, финиш в `getLastCoordinate()`
  всей геометрии (один старт + один финиш).
- Другие типы геометрий — поле `startFinish` игнорируется (согласованно с
  `arrows`/`buffer`).
- Пустая / нулевой длины геометрия (нет first/last) — фича пропускается.

## Z-index (стек снизу вверх)

Каждый decoration-manager читает z-index родительского слоя **в момент
конструирования** и ставит свой слой относительно него. Формула `startFinish`-слоя:
`parentLayer.getZIndex() + 3` — на один слот выше стрелок, у которых формула
`parentLayer.getZIndex() + 2`. Маркеры старта/финиша — самые значимые аннотации,
поэтому рисуются поверх всего. В отличие от `buffer`, `startFinish` рисуется над
линией, поэтому **сам менеджер не корректирует z-index родителя**.

Абсолютные значения зависят от того, поднял ли блок `buffer` родительскую линию
до `Z + 1` (это делает `LayerManager`, а не менеджеры). Полный стек при
`descriptor.zIndex = Z` и всех трёх декорациях (`buffer` поднял линию):

```
buffer       (абс. zIndex: Z)       формула: parentZ_buffer (= Z)
parent line  (абс. zIndex: Z + 1)   поднята блоком buffer в LayerManager
arrows       (абс. zIndex: Z + 3)   формула: parentZ_arrows (= Z+1) + 2
startFinish  (абс. zIndex: Z + 4)   формула: parentZ_sf (= Z+1) + 3   ← поверх всего
```

Без `buffer` родитель не поднимается, поэтому `parentZ = Z` для всех:
`parent = Z`, `arrows = Z + 2`, `startFinish = Z + 3`. В обоих случаях `startFinish`
строго выше `arrows`, так как оба читают один и тот же `parentZ`, а `startFinish`
использует `+3` против `+2` у `arrows` — это инвариант, не зависящий от наличия
`buffer`.

## Архитектура

### `StartFinishDecorationManager`

Файл: `projects/lib/src/lib/map-framework/runtime/decorations/start-finish-decoration-manager.ts`

Зеркалит `BufferDecorationManager` (ближайший аналог, т.к. `style` — обычный
`Style | Style[]`, а не функция). Структура и жизненный цикл идентичны:

- **Внутренний слой:** `VectorLayer` поверх `VectorSource<Point>`,
  `zIndex = parentZ + 3`, `id = '__decoration_start_finish'`, добавляется в карту.
- **Конструктор:** принимает `{ map, parentLayer, parentApi, config }`
  (`StartFinishDecorationManagerOptions`), сразу синхронизирует видимость/прозрачность,
  подписывается на события.
- **Триггеры перестроения** (через `scheduleUpdate()` + `requestAnimationFrame`,
  как у buffer/arrows):
  - `parentLayer.on('change:visible', …)` — синхронизация видимости + rebuild при показе;
  - `map.on('moveend', …)`;
  - `parentApi.onModelsCollectionChanged(…)`;
  - `parentApi.onModelsChanged?.(…)`.
  - *Примечание:* перестроение на `moveend` для иконок фиксированного размера строго
    не обязательно, но идентичный набору `buffer`/`arrows` набор триггеров проще и
    дешёв (RAF-throttling схлопывает частые события).
- **RAF-throttling:** `scheduleUpdate()` копит вызовы в один `rafId`, `rebuild()`
  выполняется один раз за кадр.

### Алгоритм `rebuild()`

```
syncVisibility(); syncOpacity();
если родитель скрыт → source.clear(); return;
parentSource = parentLayer.getSource(); если нет → source.clear(); return;

features: Feature<Point>[] = []
для каждой feature в parentSource.getFeatures():
  geom = feature.getGeometry(); если нет → continue;
  если geom не LineString и не MultiLineString → continue;
  first = geom.getFirstCoordinate(); last = geom.getLastCoordinate();
  если нет first/last → continue;

  collapsed = first[0] === last[0] && first[1] === last[1];
  если collapsed:
    style = config.collapsed ?? config.start ?? config.finish;
    если style → features.push(point(first, style, '__startfinish_collapsed_{i}'));
  иначе:
    если config.start  → features.push(point(first, config.start,  '__startfinish_start_{i}'));
    если config.finish → features.push(point(last,  config.finish, '__startfinish_finish_{i}'));

source.clear();
если features.length > 0 → source.addFeatures(features);
```

где `point(coord, style, id)` создаёт `new Feature<Point>({ geometry: new Point(coord) })`,
ставит `setId(id)` и `setStyle(Array.isArray(style) ? style : [style])`. Индекс `{i}`
обеспечивает уникальность id при нескольких фичах в слое.

### Ранний skip пустого конфига

В `LayerManager` менеджер создаётся только если
`decorations.startFinish` задан **и** содержит хотя бы одно из полей
`start`/`finish`/`collapsed`. Пустой объект `{}` не создаёт лишний слой.

### `syncVisibility` / `syncOpacity` / `dispose`

Идентичны `BufferDecorationManager`: видимость и прозрачность зеркалят родителя;
`dispose()` отменяет RAF, снимает все слушатели (`unByKey`, `unsub*`) и удаляет слой
из карты.

### Подключение в `LayerManager`

Файл: `projects/lib/src/lib/map-framework/runtime/layer-manager.ts`

1. Импорт `StartFinishDecorationManager`.
2. Расширить тип массива `decorationManagers`:
   `(ArrowDecorationManager | BufferDecorationManager | StartFinishDecorationManager)[]`.
3. Добавить блок после блока `arrows` (чтобы маркеры конструировались последними):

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

`dispose()` уже итерирует `decorationManagers` — отдельных правок не требует.

## Тесты

Файл: `projects/lib/src/lib/map-framework/runtime/decorations/start-finish-decoration-manager.spec.ts`

Структура — по образцу `buffer-decoration-manager.spec.ts` / `arrow-decoration-manager.spec.ts`:
`createTestSetup()` (map/layer/source/api), мок `requestAnimationFrame` +
`flushRAF()`, минимальный `VectorLayerDescriptor` как фикстура.

Кейсы:

1. **Z-index слоя** — `__decoration_start_finish` на `parentZ + 3`.
2. **Старт + финиш** — обычная LineString с `start` и `finish`: два Point-фичи в
   правильных координатах (first/last).
3. **Только start** — задан только `start`: одна точка в first, ничего в last.
4. **Только finish** — симметрично.
5. **Collapsed: collapsed задан** — линия first==last: одна точка со стилем `collapsed`.
6. **Collapsed: fallback на start** — first==last, `collapsed` не задан, есть `start`:
   одна точка со стилем `start`.
7. **Collapsed: fallback на finish** — first==last, заданы только `finish`: одна точка
   со стилем `finish`.
8. **Замкнутый трек** — LineString, где последняя координата равна первой → ведёт себя
   как collapsed (один маркер).
9. **MultiLineString** — один старт в `getFirstCoordinate()`, один финиш в
   `getLastCoordinate()` всей геометрии (не per-sub-line).
10. **Не-LineString геометрия** (Point/Polygon) — маркеры не создаются.
11. **Несколько фич в слое** — у каждой свои старт/финиш; id уникальны.
12. **Синхронизация видимости** — скрытие родителя очищает/прячет слой маркеров.
13. **dispose** — слой удалён из карты, слушатели сняты, RAF отменён.

## Демо

Новый отдельный демо-компонент (по решению — не расширять `map-line-buffer`):

- Каталог: `projects/demo/src/app/map-line-start-finish/`
  (`*.component.ts` / `*.html` / `*.scss`), standalone, по образцу
  `map-line-buffer.component.ts`.
- Маршрут в `projects/demo/src/app/app.routes.ts`:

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

- Содержимое демо:
  - LineString-трек (можно переиспользовать координаты из `map-line-buffer`).
  - `startFinish.start` и `startFinish.finish` как OL `Style` с `Icon`, где
    `src` — inline SVG data-URI (зелёный маркер старта, клетчатый/красный финиша).
    Это держит демо самодостаточным (без бинарных ассетов) и при этом демонстрирует
    реальный asset-agnostic путь `new Icon({ src })`. Допустимо использовать
    `RegularShape`/`CircleStyle` вместо `Icon`, если так нагляднее.
  - Кнопка-переключатель «замкнуть трек» (последняя точка = первой) для демонстрации
    `collapsed`-маркера.
  - Опционально — комбинация с `arrows`/`buffer`, чтобы показать стек z-index.

## Чейнджлог

Файл: `docs/changelog/line-decorations-start-finish.md` — на русском, в формате
`line-decorations-buffer.md`: разделы «Что нового», «API» (новый тип + расширенный
`LineDecorations` + пример использования), «Семантика/Поддерживаемые геометрии»,
«Z-index стек», «Демо». Указать per-feature семантику и поведение `collapsed`.

## Затрагиваемые файлы

**Создаются:**

- `projects/lib/src/lib/map-framework/runtime/decorations/start-finish-decoration-manager.ts`
- `projects/lib/src/lib/map-framework/runtime/decorations/start-finish-decoration-manager.spec.ts`
- `projects/demo/src/app/map-line-start-finish/map-line-start-finish.component.ts`
- `projects/demo/src/app/map-line-start-finish/map-line-start-finish.component.html`
- `projects/demo/src/app/map-line-start-finish/map-line-start-finish.component.scss`
- `docs/changelog/line-decorations-start-finish.md`

**Изменяются:**

- `projects/lib/src/lib/map-framework/public/types.ts` — тип `StartFinishDecoration`
  + поле `startFinish` в `LineDecorations`.
- `projects/lib/src/lib/map-framework/runtime/layer-manager.ts` — импорт, тип массива
  `decorationManagers`, блок конструирования менеджера.
- `projects/demo/src/app/app.routes.ts` — маршрут нового демо.

## Совместимость и версионирование

- Полностью аддитивно: новое опциональное поле, существующее поведение не меняется.
- Минорный релиз. Если в репозитории ведётся CHANGELOG/версия — добавить запись по
  обычному процессу.

## Открытые вопросы

Нет — все решения зафиксированы (имя `startFinish`, per-feature семантика, точное
равенство для `collapsed`, z-index `parentZ + 3`, отдельное демо, чейнджлог).
