# Changelog

Все значимые изменения проекта документируются в этом каталоге.

Формат основан на [Keep a Changelog](https://keepachangelog.com/ru/1.1.0/),
проект придерживается [семантического версионирования](https://semver.org/lang/ru/).
Подробности по каждой версии — в отдельном файле (ссылки внизу).

## [19.6.11] — 2026-06-25

### Добавлено

- **LineDecorations:** новая декорация `startFinish` — маркеры старта/финиша в концах
  `LineString` (готовые OL `Style`, обработка вырожденной/замкнутой линии через
  `collapsed`, поддержка `MultiLineString`). Менеджер `StartFinishDecorationManager`,
  демо `map-line-start-finish`.

[19.6.11]: ./19.6.11.md
