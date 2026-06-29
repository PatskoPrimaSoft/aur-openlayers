import type OlMap from 'ol/Map';

import type { MapExportImageOptions } from '../../public/types';
import { compositeViewport } from './composite-viewport';

/**
 * Создаёт функцию `exportImage` для конкретной карты.
 *
 * Параллельные вызовы сериализуются (общий мутируемый `map`): каждый следующий
 * экспорт стартует только после завершения предыдущего. Цикл одного экспорта:
 * snapshot → setSize → fit → ожидание `rendercomplete` → композит → restore.
 *
 * Инвариант: подписка `map.once('rendercomplete')` и последующие
 * `setSize`/`fit`/`render` выполняются синхронно (никаких `await` до подписки),
 * иначе следующий экспорт мог бы поймать `rendercomplete` от restore-рендера
 * предыдущего.
 */
export function createExportImage(
  map: OlMap,
): (options: MapExportImageOptions) => Promise<string> {
  let tail: Promise<unknown> = Promise.resolve();

  const doExport = async (options: MapExportImageOptions): Promise<string> => {
    const view = map.getView();
    const size0 = map.getSize();
    if (!size0) {
      throw new Error('exportImage: map has no size yet (is it added to the DOM?)');
    }
    const resolution0 = view.getResolution();
    const center0 = view.getCenter();
    const extent0 = view.calculateExtent(size0);

    const {
      size,
      format = 'image/png',
      quality = 0.92,
      background,
      fit = 'currentExtent',
    } = options;

    try {
      const rendered = new Promise<void>((resolve) => {
        map.once('rendercomplete', () => resolve());
      });

      map.setSize(size);
      if (fit === 'currentExtent') {
        view.fit(extent0, { size });
      } else {
        if (resolution0 != null) view.setResolution(resolution0);
        if (center0) view.setCenter(center0);
      }
      map.render(); // гарантия кадра даже при size === size0

      await rendered;

      const canvas = compositeViewport(map.getViewport(), size, { background });
      return canvas.toDataURL(format, quality);
    } finally {
      map.setSize(size0);
      if (resolution0 != null) view.setResolution(resolution0);
      if (center0) view.setCenter(center0);
      map.render();
    }
  };

  return (options: MapExportImageOptions): Promise<string> => {
    const run = tail.then(() => doExport(options));
    tail = run.catch(() => {}); // очередь переживает ошибку одного экспорта
    return run;
  };
}
