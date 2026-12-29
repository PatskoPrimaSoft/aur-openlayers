# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Что это

Angular workspace с двумя проектами:

- **`projects/lib`** — библиотека `aur-openlayers`, публикуется в npm. Декларативная надстройка над OpenLayers: слои, фичи, стили и интеракции описываются через `MapSchema`, движок сам синхронизирует бизнес-модель с картой.
- **`projects/demo`** — демо-приложение (по одному роуту на сценарий), деплоится на GitHub Pages при каждом пуше в master.

Документация проекта (README, changelog, планы) ведётся на русском.

## Команды

```bash
npm run start:demo                                        # dev-сервер демо
npx ng build lib                                          # сборка библиотеки (production по умолчанию)
npx ng build demo --configuration production              # сборка демо
npx ng test lib --watch=false --browsers=ChromeHeadless   # тесты библиотеки, один прогон (как в CI)
npx ng test lib                                           # тесты в watch-режиме
```

Один spec-файл: `npx ng test lib --include='**/map-context.spec.ts' --watch=false --browsers=ChromeHeadless`

Линтер не настроен. Тесты живут только в `projects/lib` (Jasmine/Karma).

## Релиз

Публикацию делает GitHub Actions (`.github/workflows/publish-npm.yml`), не вручную:

1. Поднять версию в `projects/lib/package.json` — **изменение этого файла в master и есть триггер публикации** (workflow сравнивает версию с опубликованной в npm и публикует, если она отличается). Версия в корневом `package.json` остаётся `0.0.0`.
2. Старшая версия пакета соответствует старшей версии Angular. Номер релиза определяет владелец пакета.
3. Перед релизом обязателен changelog: файл `changelog/<версия>.md` + запись в `changelog/README.md` (формат Keep a Changelog, на русском — см. скилл `writing-changelog`).

## Архитектура библиотеки

Всё ядро — в `projects/lib/src/lib/map-framework/`:

- **`public/types.ts`** — декларативный контракт: `MapSchema` (единый источник правды по карте), `VectorLayerDescriptor` (слой: id, кластеризация, feature), `FeatureDescriptor` (фича: двусторонняя синхронизация `model ↔ geometry` через `fromModel`/`applyGeometryToModel`, стили с состояниями в `style.states`, интеракции, popup).
- **`runtime/`** — движок: `MapContext` (типизированный доступ к слоям, батчинг, popup-host), `LayerManager`, `interaction-manager` (hit-test, hover/select/click/drag/modify), `scheduler` (батчинг с политиками `microtask`/`raf`), `style/` (пайплайн стилей), `decorations/` (декорации линий: arrows, buffer, startFinish), `export/` (снимок карты `exportImage`).
- **`projects/lib/docs/contract.md`** — нормативный контракт поведения интеракций (порядок обработчиков, propagation, hit-test). При изменении интеракций сверяться и обновлять его.

Ключевые инварианты (подробно — в README):

- Данные меняются только через API слоя: `setModels`, `mutate`, `mutateMany`, `setFeatureStates`. Прямые манипуляции `ol/Feature` в обход контракта запрещены.
- Изменения, инициированные картой (drag/modify), приходят через `onModelsChanged` — единственный канал обратной синхронизации с внешним состоянием.

Демо импортирует библиотеку по относительному пути (`../../../../lib/src/lib/map-framework`), не через собранный пакет — изменения в lib видны в демо сразу.

## Конвенции разработки

- Планы и дизайн-спеки фич коммитятся в `docs/superpowers/plans/` и `docs/superpowers/specs/` (`YYYY-MM-DD-<slug>.md`).
- Черновики changelog-описаний фич — в `docs/changelog/`.
- На каждый новый сценарий библиотеки добавляется демо-роут в `projects/demo/src/app/`.
