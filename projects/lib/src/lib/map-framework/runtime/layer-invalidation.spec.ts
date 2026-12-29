import Map from 'ol/Map';
import View from 'ol/View';
import Point from 'ol/geom/Point';
import Style from 'ol/style/Style';
import Fill from 'ol/style/Fill';
import CircleStyle from 'ol/style/Circle';
import type { VectorLayerDescriptor } from '../public/types';
import { LayerManager } from './layer-manager';

describe('Layer invalidation', () => {
  it('coalesces requests without replacing features and cancels pending work on dispose', async () => {
    const layer: VectorLayerDescriptor<{ id: string }, Point, { radius: number }> = {
      id: 'places',
      feature: {
        id: model => model.id,
        geometry: {
          fromModel: () => new Point([0, 0]),
          applyGeometryToModel: model => model,
        },
        style: { base: { radius: 5 }, render: () => new Style() },
      },
    };
    const map = new Map({ view: new View({ center: [0, 0], zoom: 5 }) });
    const manager = LayerManager.create(map, { layers: [layer] });
    const ctx = manager.getContext();
    const api = ctx.layers['places'];
    const model = { id: 'center' };
    api.setModels([model]);
    await Promise.resolve();
    const vector = manager.getLayer('places')!;
    const feature = vector.getSource()!.getFeatureById(model.id);
    const changed = spyOn(vector, 'changed').and.callThrough();
    const collection = jasmine.createSpy('collection');
    const unsubscribe = api.onModelsCollectionChanged(collection);
    ctx.batch(() => {
      api.invalidate();
      api.invalidate();
    });
    await Promise.resolve();
    expect(changed).toHaveBeenCalledTimes(1);
    expect(collection).not.toHaveBeenCalled();
    expect(api.getModelById(model.id)).toBe(model);
    expect(feature).toBeTruthy();
    expect(vector.getSource()!.getFeatureById(model.id)).toBe(feature);
    unsubscribe();
    api.invalidate();
    manager.dispose();
    await Promise.resolve();
    expect(changed).toHaveBeenCalledTimes(1);
    map.dispose();
  });

  it('exports the updated layer after invalidate and restores the map view', async () => {
    const target = document.createElement('div');
    target.style.cssText = 'width:120px;height:120px';
    document.body.appendChild(target);
    const map = new Map({
      target,
      controls: [],
      view: new View({ center: [0, 0], zoom: 5 }),
    });
    let color = 'red';
    const layer: VectorLayerDescriptor<{ id: string }, Point, { color: string }> = {
      id: 'places',
      feature: {
        id: model => model.id,
        geometry: {
          fromModel: () => new Point([0, 0]),
          applyGeometryToModel: model => model,
        },
        style: {
          base: () => ({ color }),
          cacheKey: opts => opts.color,
          render: opts => new Style({
            image: new CircleStyle({ radius: 8, fill: new Fill({ color: opts.color }) }),
          }),
        },
      },
    };
    const manager = LayerManager.create(map, { layers: [layer] });
    const ctx = manager.getContext();
    const api = ctx.layers['places'];
    const sampleCenter = async () => {
      const image = new Image();
      image.src = await ctx.exportImage({ size: [80, 80], fit: 'currentResolution' });
      await image.decode();
      const canvas = document.createElement('canvas').getContext('2d')!;
      canvas.drawImage(image, 0, 0);
      return Array.from(canvas.getImageData(40, 40, 1, 1).data);
    };
    try {
      api.setModels([{ id: 'center' }]);
      expect(await sampleCenter()).toEqual([255, 0, 0, 255]);
      color = 'blue';
      api.invalidate();
      expect(await sampleCenter()).toEqual([0, 0, 255, 255]);
      expect(map.getView().getCenter()).toEqual([0, 0]);
      expect(map.getView().getZoom()).toBeCloseTo(5);
      expect(map.getSize()).toEqual([120, 120]);
    } finally {
      manager.dispose();
      map.setTarget(undefined);
      map.dispose();
      target.remove();
    }
  });
});
