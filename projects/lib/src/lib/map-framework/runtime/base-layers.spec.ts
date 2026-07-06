import Map from 'ol/Map';
import TileLayer from 'ol/layer/Tile';
import View from 'ol/View';
import Point from 'ol/geom/Point';
import Style from 'ol/style/Style';

import { BASE_LAYERS_ZINDEX_FLOOR } from '../public/types';
import type { MapSchema, VectorLayerDescriptor } from '../public/types';
import { BaseLayersManager } from './base-layers';
import { LayerManager } from './layer-manager';

const createMap = () =>
  new Map({
    target: document.createElement('div'),
    view: new View({ center: [0, 0], zoom: 2 }),
    layers: [],
  });

describe('BaseLayersManager', () => {
  describe('создание', () => {
    it('монтирует initial-подложку с zIndex = FLOOR + i в порядке массива фабрики', () => {
      const map = createMap();
      const lower = new TileLayer();
      const upper = new TileLayer();
      const manager = new BaseLayersManager(map, {
        definitions: [{ id: 'sea', create: () => [lower, upper] }],
        initial: 'sea',
      });

      expect(map.getLayers().getArray()).toEqual([lower, upper]);
      expect(lower.getZIndex()).toBe(BASE_LAYERS_ZINDEX_FLOOR);
      expect(upper.getZIndex()).toBe(BASE_LAYERS_ZINDEX_FLOOR + 1);
      expect(manager.current()).toBe('sea');
    });

    it('бросает, если initial отсутствует в definitions (карта не тронута)', () => {
      const map = createMap();
      expect(
        () =>
          new BaseLayersManager(map, {
            definitions: [{ id: 'osm', create: () => [new TileLayer()] }],
            initial: 'missing',
          }),
      ).toThrowError(/initial/);
      expect(map.getLayers().getLength()).toBe(0);
    });

    it('бросает при дубликатах id в definitions (карта не тронута)', () => {
      const map = createMap();
      expect(
        () =>
          new BaseLayersManager(map, {
            definitions: [
              { id: 'osm', create: () => [new TileLayer()] },
              { id: 'osm', create: () => [new TileLayer()] },
            ],
            initial: 'osm',
          }),
      ).toThrowError(/duplicate/);
      expect(map.getLayers().getLength()).toBe(0);
    });
  });

  describe('set()', () => {
    it('меняет подложку create-then-swap: старые слои сняты, новые с zIndex = FLOOR + i', () => {
      const map = createMap();
      const a = new TileLayer();
      const b0 = new TileLayer();
      const b1 = new TileLayer();
      const manager = new BaseLayersManager(map, {
        definitions: [
          { id: 'a', create: () => [a] },
          { id: 'b', create: () => [b0, b1] },
        ],
        initial: 'a',
      });

      manager.set('b');

      expect(map.getLayers().getArray()).toEqual([b0, b1]);
      expect(b0.getZIndex()).toBe(BASE_LAYERS_ZINDEX_FLOOR);
      expect(b1.getZIndex()).toBe(BASE_LAYERS_ZINDEX_FLOOR + 1);
      expect(manager.current()).toBe('b');

      // обратное переключение с составной подложки: снимаются ОБА её слоя
      manager.set('a');
      expect(map.getLayers().getArray()).toEqual([a]);
      expect(manager.current()).toBe('a');
    });

    it('set с текущим id — no-op: фабрика не вызывается повторно, инстансы те же', () => {
      const map = createMap();
      const a = new TileLayer();
      const createA = jasmine.createSpy('createA').and.returnValue([a]);
      const manager = new BaseLayersManager(map, {
        definitions: [{ id: 'a', create: createA }],
        initial: 'a',
      });
      expect(createA).toHaveBeenCalledTimes(1);

      manager.set('a');

      expect(createA).toHaveBeenCalledTimes(1);
      expect(map.getLayers().getArray()).toEqual([a]);
    });

    it('set с неизвестным id — no-op + console.warn', () => {
      const warn = spyOn(console, 'warn');
      const map = createMap();
      const a = new TileLayer();
      const manager = new BaseLayersManager(map, {
        definitions: [{ id: 'a', create: () => [a] }],
        initial: 'a',
      });

      manager.set('missing');

      expect(warn).toHaveBeenCalled();
      expect(map.getLayers().getArray()).toEqual([a]);
      expect(manager.current()).toBe('a');
    });

    it('исключение из фабрики пропагируется, карта остаётся на прежней подложке', () => {
      const map = createMap();
      const a = new TileLayer();
      const manager = new BaseLayersManager(map, {
        definitions: [
          { id: 'a', create: () => [a] },
          {
            id: 'broken',
            create: () => {
              throw new Error('factory failed');
            },
          },
        ],
        initial: 'a',
      });

      expect(() => manager.set('broken')).toThrowError('factory failed');
      expect(map.getLayers().getArray()).toEqual([a]);
      expect(manager.current()).toBe('a');
    });
  });

  describe('onChange / dispose', () => {
    const createTwoDefs = () => {
      const map = createMap();
      const manager = new BaseLayersManager(map, {
        definitions: [
          { id: 'a', create: () => [new TileLayer()] },
          { id: 'b', create: () => [new TileLayer()] },
        ],
        initial: 'a',
      });
      return { map, manager };
    };

    it('onChange зовётся после смены; внутри колбэка current() — уже новый id', () => {
      const { manager } = createTwoDefs();
      const seen: string[] = [];
      manager.onChange((id) => seen.push(`${id}:${manager.current()}`));

      manager.set('b');

      expect(seen).toEqual(['b:b']);
    });

    it('onChange не зовётся на no-op (тот же id, неизвестный id)', () => {
      spyOn(console, 'warn');
      const { manager } = createTwoDefs();
      const cb = jasmine.createSpy('cb');
      manager.onChange(cb);

      manager.set('a');
      manager.set('missing');

      expect(cb).not.toHaveBeenCalled();
    });

    it('отписка прекращает уведомления', () => {
      const { manager } = createTwoDefs();
      const cb = jasmine.createSpy('cb');
      const off = manager.onChange(cb);
      off();

      manager.set('b');

      expect(cb).not.toHaveBeenCalled();
    });

    it('dispose снимает base-слои; set после dispose — тихий no-op', () => {
      const { map, manager } = createTwoDefs();
      const cb = jasmine.createSpy('cb');
      manager.onChange(cb);

      manager.dispose();

      expect(map.getLayers().getLength()).toBe(0);
      manager.set('b');
      expect(map.getLayers().getLength()).toBe(0);
      expect(cb).not.toHaveBeenCalled();
      expect(manager.current()).toBe('a');
    });

    it('onChange после dispose возвращает пустую отписку и не регистрирует колбэк', () => {
      const { manager } = createTwoDefs();
      manager.dispose();

      const cb = jasmine.createSpy('cb');
      const off = manager.onChange(cb);

      expect(off).toEqual(jasmine.any(Function));
      off(); // не бросает
      expect(cb).not.toHaveBeenCalled();
    });

    it('повторный dispose — no-op (идемпотентность)', () => {
      const { map, manager } = createTwoDefs();

      manager.dispose();

      expect(() => manager.dispose()).not.toThrow();
      expect(map.getLayers().getLength()).toBe(0);
      expect(manager.current()).toBe('a');
    });
  });
});

type PointModel = { id: string; coords: [number, number] };

const pointsLayer = (zIndex?: number): VectorLayerDescriptor<any, any, any, any> => ({
  id: 'points',
  ...(zIndex !== undefined ? { zIndex } : {}),
  feature: {
    id: (m: PointModel) => m.id,
    geometry: {
      fromModel: (m: PointModel) => new Point(m.coords),
      applyGeometryToModel: (prev: PointModel) => prev,
    },
    style: {
      base: () => ({ color: 'red' }),
      render: () => new Style(),
    },
  },
});

describe('LayerManager + baseLayers', () => {
  it('создаёт initial-подложку, отдаёт ctx.baseLayers; подложка ниже векторного слоя с отрицательным zIndex', () => {
    const map = createMap();
    const base = new TileLayer();
    const schema: MapSchema<readonly VectorLayerDescriptor<any, any, any, any>[]> = {
      layers: [pointsLayer(-5)],
      baseLayers: {
        definitions: [{ id: 'osm', create: () => [base] }],
        initial: 'osm',
      },
    };
    const manager = LayerManager.create(map, schema);
    const ctx = manager.getContext();

    expect(ctx.baseLayers).toBeDefined();
    expect(ctx.baseLayers!.current()).toBe('osm');
    expect(map.getLayers().getLength()).toBe(2); // base + векторный слой схемы

    const vector = manager.getLayer('points')!;
    expect(base.getZIndex()).toBe(BASE_LAYERS_ZINDEX_FLOOR);
    expect(base.getZIndex()!).toBeLessThan(vector.getZIndex()!); // -1_000_000 < -5

    manager.dispose();
    expect(map.getLayers().getLength()).toBe(0); // base-слои сняты вместе с остальным
  });

  it('set() не пересоздаёт векторные слои (те же инстансы на карте)', () => {
    const map = createMap();
    const schema: MapSchema<readonly VectorLayerDescriptor<any, any, any, any>[]> = {
      layers: [pointsLayer()],
      baseLayers: {
        definitions: [
          { id: 'a', create: () => [new TileLayer()] },
          { id: 'b', create: () => [new TileLayer()] },
        ],
        initial: 'a',
      },
    };
    const manager = LayerManager.create(map, schema);
    const vectorBefore = manager.getLayer('points')!;

    manager.getContext().baseLayers!.set('b');

    expect(manager.getLayer('points')).toBe(vectorBefore);
    expect(map.getLayers().getArray()).toContain(vectorBefore);
    expect(manager.getContext().baseLayers!.current()).toBe('b');

    manager.dispose();
  });

  it('без секции baseLayers: ctx.baseLayers === undefined, библиотека не добавляет base-слоёв', () => {
    const map = createMap();
    const schema: MapSchema<readonly VectorLayerDescriptor<any, any, any, any>[]> = {
      layers: [pointsLayer()],
    };
    const manager = LayerManager.create(map, schema);

    expect(manager.getContext().baseLayers).toBeUndefined();
    expect(map.getLayers().getLength()).toBe(1); // только векторный слой схемы

    manager.dispose();
  });
});
