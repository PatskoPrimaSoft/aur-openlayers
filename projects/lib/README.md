# aur-openlayers

Библиотека для работы со слоями OpenLayers в Angular. Описывайте геометрию, стили
и взаимодействия в схеме карты. `LayerManager` связывает модели с объектами OpenLayers
и управляет жизненным циклом слоёв.

## Подключение

Пакет рассчитан на `@angular/core ^21.2.27` и `ol ^6.5.0`. Для установки
локальной сборки из каталога приложения укажите путь к архиву, созданному
командой `npm pack`. Замените `<версия>` на версию из имени файла.

```bash
npm install "./aur-openlayers-<версия>.tgz" ol@6.5.0
npm install --save-dev @types/ol@6.5.3
```

Для установки из npm вместо пути к архиву укажите `aur-openlayers@<версия>`.
Проверьте `peerDependencies` выбранного релиза. Для стандартных элементов
управления OpenLayers подключите `ol/ol.css` в глобальных стилях приложения
и задайте высоту контейнера карты.

## Слой точек

Передайте созданную карту и координаты в проекции её вида. Пример добавляет
слой только для чтения.

```ts
import type Map from 'ol/Map';
import Point from 'ol/geom/Point';
import { Circle, Fill, Style } from 'ol/style';
import { LayerManager, type VectorLayerDescriptor } from 'aur-openlayers';

type Place = { id: string; coords: number[] };

function attachPlaces(map: Map, places: Place[]) {
  const layer: VectorLayerDescriptor<Place, Point, { radius: number }> = {
    id: 'places',
    feature: {
      id: place => place.id,
      geometry: {
        fromModel: place => new Point(place.coords),
        applyGeometryToModel: place => place,
      },
      style: {
        base: { radius: 6 },
        render: ({ radius }) => new Style({
          image: new Circle({ radius, fill: new Fill({ color: '#1976d2' }) }),
        }),
      },
    },
  };
  const manager = LayerManager.create(map, { layers: [layer] });
  manager.getContext().layers['places'].setModels(places);
  return manager;
}
```

Передавайте в `setModels` полный список точек с уникальными идентификаторами.
Для изменения одной точки используйте `manager.getContext().layers['places'].mutate(id, update)`,
где `update` возвращает обновлённую модель.

При уничтожении компонента вызовите `manager.dispose()`. Если компонент
сам создал карту, отсоедините её от DOM через `map.setTarget(undefined)`
и вызовите `map.dispose()`.

[Документация и примеры](https://github.com/NikolayNN/aur-openlayers) · [Демо](https://nikolaynn.github.io/aur-openlayers/)
