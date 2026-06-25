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
