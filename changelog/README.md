# Changelog

Все значимые изменения проекта документируются в этом каталоге.

Формат основан на [Keep a Changelog](https://keepachangelog.com/ru/1.1.0/),
проект придерживается [семантического версионирования](https://semver.org/lang/ru/).
Подробности по каждой версии — в отдельном файле (ссылки внизу).

## [19.7.0] — 2026-07-06

### Добавлено

- **MapSchema/MapContext:** секция `baseLayers` и API `ctx.baseLayers`
  (`set`/`current`/`onChange`) — библиотека владеет подложками карты: стартовая
  подложка, атомарное переключение (create-then-swap), гарантия «подложка ниже
  векторных слоёв» (`BASE_LAYERS_ZINDEX_FLOOR`), очистка в `dispose()`, составные
  подложки из нескольких слоёв. Новые типы `BaseLayerDefinition`, `BaseLayersApi`,
  демо `map-base-layers`.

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

[19.7.0]: ./19.7.0.md
[19.6.12]: ./19.6.12.md
[19.6.11]: ./19.6.11.md
