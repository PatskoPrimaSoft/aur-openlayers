import type OlMap from 'ol/Map';

import type { BaseLayersApi, BatchOptions, MapContext, PopupHostApi, VectorLayerApi, ViewFitOptions } from '../public/types';
import { FlushScheduler } from './scheduler';
import { collectLayersExtent, toOlFitOptions } from './fit-layer.utils';
import { createExportImage } from './export/export-image';

export const createMapContext = (
  map: OlMap,
  layers: Record<string, VectorLayerApi<any, any>>,
  popupHost?: PopupHostApi,
  scheduler: FlushScheduler = new FlushScheduler(),
  baseLayers?: BaseLayersApi,
): MapContext => {
  return {
    map,
    layers,
    popupHost,
    baseLayers,
    batch: (fn: () => void, options?: BatchOptions) => scheduler.batch(fn, options),
    centerOnAllLayers: (opts?: ViewFitOptions) => {
      const extent = collectLayersExtent(layers);
      if (extent) map.getView().fit(extent, toOlFitOptions(opts, map));
    },
    centerOnLayers: (layerIds: ReadonlyArray<string>, opts?: ViewFitOptions) => {
      const extent = collectLayersExtent(layers, layerIds);
      if (extent) map.getView().fit(extent, toOlFitOptions(opts, map));
    },
    exportImage: createExportImage(map),
  };
};
