# aur-openlayers

Библиотека для Angular, которая связывает модели приложения со слоями OpenLayers.
В `MapSchema` описываются геометрия, стили и реакции на действия пользователя.
`LayerManager` создаёт слои на существующей карте и синхронизирует объекты с моделями.

[Документация](https://aur-openlayers.superdocs.cloud/) · [Демо](https://nikolaynn.github.io/aur-openlayers/) · [История релизов](changelog/README.md)

## Совместимость

| Зависимость | Диапазон для потребителя | Версия в сборке |
| --- | --- | --- |
| `@angular/core` | `^21.2.27` | `21.2.27` |
| `ol` | `^6.5.0` | `6.5.0` |

Таблица относится к исходному коду этой ветки. Для опубликованной версии
проверьте `npm view aur-openlayers@<версия> peerDependencies`.
Демо использует Zone.js и `provideZoneChangeDetection`. В списке
[peerDependencies библиотеки](projects/lib/package.json) Zone.js нет.

## Начало работы

1. [Установите зависимости](projects/lib/README.md#подключение).
   Импортируйте `LayerManager` и типы из `aur-openlayers`.
2. Создайте карту OpenLayers, когда контейнер появился в DOM и имеет ненулевые размеры.
   Передайте карту и схему в `LayerManager.create(map, schema)`, как в
   [примере со слоем точек](projects/lib/README.md#слой-точек).
3. Получите контекст через `manager.getContext()`. Обращайтесь к слою
   по идентификатору из схемы через `ctx.layers[id]`.
4. При уничтожении компонента отмените подписки и вызовите `manager.dispose()`.
   За освобождение самой карты отвечает создавший её компонент.

В демо [MapHostComponent](projects/demo/src/app/shared/map-host/map-host.component.ts)
управляет жизненным циклом карты. [Пример с точками](projects/demo/src/app/simple-map/)
показывает, как передать ему конфигурацию слоя.

## Обновление данных

| Задача | API |
| --- | --- |
| Заменить коллекцию моделей с уникальными идентификаторами | `layer.setModels(models)` |
| Изменить модель и синхронизировать геометрию | `layer.mutate(id, update)` |
| Получить изменения моделей при редактировании на карте | `layer.onModelsChanged?.(callback)` |
| Отследить изменение состава коллекции | `layer.onModelsCollectionChanged(callback)` |
| Перерисовать слой без замены моделей | `layer.invalidate()` |
| Сгруппировать несколько обновлений | `ctx.batch(fn)` |

Приложение задаёт стили в дескрипторе объекта. Если результат отрисовки
зависит от внешних параметров, учитывайте их в `cacheKey` при использовании
кеша стилей. После изменения параметров вызовите `invalidate()`.

[Публичные типы](projects/lib/src/lib/map-framework/public/types.ts) описывают
параметры схемы и методы API. [Контракт поведения](projects/lib/docs/contract.md)
определяет порядок обработки событий, правила выбора объектов и обновления моделей.

## Примеры

- [Базовые слои](projects/demo/src/app/map-base-layers/) и [центрирование по слоям](projects/demo/src/app/center-on-layers/)
- [Выбор объектов](projects/demo/src/app/map-select-interaction/) и [всплывающие карточки](projects/demo/src/app/static-map-point-popup/)
- [Кластеризация точек](projects/demo/src/app/map-five-points-cluster/) и [редактирование полигонов](projects/demo/src/app/map-polygons-modify/)
- [Экспорт изображения](projects/demo/src/app/map-export-image/)

## Разработка

В CI используется Node.js 24. Команды выполняются из корня репозитория.
Для тестов нужен Chrome или Chromium с заданной переменной `CHROME_BIN`.

```bash
npm ci
npm run start:demo
```

Для проверки изменений выполните в отдельном терминале

```bash
npx ng test lib --watch=false --browsers=ChromeHeadless
npx ng build lib --configuration production
npx ng build demo --configuration production
npm pack ./dist/lib
```

Демо работает с исходниками библиотеки. Чтобы проверить именно собранный пакет,
установите полученный архив в отдельное приложение по [инструкции](projects/lib/README.md#подключение).

[Подготовка релиза](projects/lib/docs/publish-readme.md)
