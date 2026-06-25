import Feature from 'ol/Feature';
import { LineString, MultiLineString, Point } from 'ol/geom';
import Map from 'ol/Map';
import View from 'ol/View';
import VectorLayer from 'ol/layer/Vector';
import VectorSource from 'ol/source/Vector';
import Style from 'ol/style/Style';
import CircleStyle from 'ol/style/Circle';
import Fill from 'ol/style/Fill';

import type { VectorLayerDescriptor } from '../../public/types';
import { createMapContext } from '../map-context';
import { PlainVectorLayer } from '../plain-layer';
import { StartFinishDecorationManager } from './start-finish-decoration-manager';

type LineModel = { id: string; coords: number[][] };

const createTestSetup = () => {
  const map = new Map({
    target: document.createElement('div'),
    view: new View({ center: [0, 0], zoom: 10, resolution: 10 }),
    layers: [],
  });

  const source = new VectorSource<LineString>();
  const parentLayer = new VectorLayer({ source, zIndex: 5 });
  map.addLayer(parentLayer);

  const descriptor: VectorLayerDescriptor<LineModel, LineString, { w: number }> = {
    id: 'lines',
    zIndex: 5,
    feature: {
      id: (m) => m.id,
      geometry: {
        fromModel: (m) => new LineString(m.coords),
        applyGeometryToModel: (prev) => prev,
      },
      style: {
        base: () => ({ w: 1 }),
        render: () => new Style(),
      },
    },
  };

  const ctx = createMapContext(map, {});
  const api = new PlainVectorLayer({ descriptor, layer: parentLayer, source, ctx, scheduleInvalidate: () => {} });

  return { map, parentLayer, source, api, ctx };
};

const markerStyle = (color: string) =>
  new Style({ image: new CircleStyle({ radius: 4, fill: new Fill({ color }) }) });

const sfLayer = (map: Map) =>
  map.getLayers().getArray().find((l) => l.get('id') === '__decoration_start_finish') as VectorLayer;

const sfFeatures = (map: Map) =>
  (sfLayer(map).getSource() as VectorSource<Point>).getFeatures();

describe('StartFinishDecorationManager', () => {
  let callbacks: FrameRequestCallback[];

  beforeEach(() => {
    callbacks = [];
    spyOn(window, 'requestAnimationFrame').and.callFake((cb) => {
      callbacks.push(cb);
      return callbacks.length;
    });
    spyOn(window, 'cancelAnimationFrame').and.stub();
  });

  const flushRAF = () => {
    while (callbacks.length > 0) {
      callbacks.shift()!(0);
    }
  };

  it('creates an internal layer with id and zIndex = parent + 3', () => {
    const { map, parentLayer, api } = createTestSetup();
    const initialLayerCount = map.getLayers().getLength();

    const manager = new StartFinishDecorationManager({
      map, parentLayer, parentApi: api,
      config: { start: markerStyle('green'), finish: markerStyle('red') },
    });

    expect(map.getLayers().getLength()).toBe(initialLayerCount + 1);
    expect(sfLayer(map).getZIndex()).toBe(8); // parent 5 + 3

    manager.dispose();
  });

  it('renders start and finish markers at first/last coordinates', () => {
    const { map, parentLayer, api } = createTestSetup();
    const start = markerStyle('green');
    const finish = markerStyle('red');
    const manager = new StartFinishDecorationManager({
      map, parentLayer, parentApi: api, config: { start, finish },
    });

    api.setModels([{ id: 'l1', coords: [[0, 0], [100, 0], [200, 0]] }]);
    flushRAF();

    const feats = sfFeatures(map);
    expect(feats.length).toBe(2);

    const startF = feats.find((f) => f.getId() === '__startfinish_start_0')!;
    const finishF = feats.find((f) => f.getId() === '__startfinish_finish_0')!;
    expect((startF.getGeometry() as Point).getCoordinates()).toEqual([0, 0]);
    expect((finishF.getGeometry() as Point).getCoordinates()).toEqual([200, 0]);
    expect((startF.getStyle() as Style[])[0]).toBe(start);
    expect((finishF.getStyle() as Style[])[0]).toBe(finish);

    manager.dispose();
  });

  it('renders only start when finish is not configured', () => {
    const { map, parentLayer, api } = createTestSetup();
    const manager = new StartFinishDecorationManager({
      map, parentLayer, parentApi: api, config: { start: markerStyle('green') },
    });

    api.setModels([{ id: 'l1', coords: [[0, 0], [200, 0]] }]);
    flushRAF();

    const feats = sfFeatures(map);
    expect(feats.length).toBe(1);
    expect(feats[0].getId()).toBe('__startfinish_start_0');

    manager.dispose();
  });

  it('renders only finish when start is not configured', () => {
    const { map, parentLayer, api } = createTestSetup();
    const manager = new StartFinishDecorationManager({
      map, parentLayer, parentApi: api, config: { finish: markerStyle('red') },
    });

    api.setModels([{ id: 'l1', coords: [[0, 0], [200, 0]] }]);
    flushRAF();

    const feats = sfFeatures(map);
    expect(feats.length).toBe(1);
    expect(feats[0].getId()).toBe('__startfinish_finish_0');

    manager.dispose();
  });

  it('renders a single collapsed marker (collapsed style) when first == last', () => {
    const { map, parentLayer, api } = createTestSetup();
    const collapsed = markerStyle('blue');
    const manager = new StartFinishDecorationManager({
      map, parentLayer, parentApi: api,
      config: { start: markerStyle('green'), finish: markerStyle('red'), collapsed },
    });

    api.setModels([{ id: 'l1', coords: [[0, 0], [10, 0], [0, 0]] }]);
    flushRAF();

    const feats = sfFeatures(map);
    expect(feats.length).toBe(1);
    expect(feats[0].getId()).toBe('__startfinish_collapsed_0');
    expect((feats[0].getGeometry() as Point).getCoordinates()).toEqual([0, 0]);
    expect((feats[0].getStyle() as Style[])[0]).toBe(collapsed);

    manager.dispose();
  });

  it('falls back to start style for collapsed when collapsed is unset', () => {
    const { map, parentLayer, api } = createTestSetup();
    const start = markerStyle('green');
    const manager = new StartFinishDecorationManager({
      map, parentLayer, parentApi: api, config: { start, finish: markerStyle('red') },
    });

    api.setModels([{ id: 'l1', coords: [[0, 0], [10, 0], [0, 0]] }]);
    flushRAF();

    const feats = sfFeatures(map);
    expect(feats.length).toBe(1);
    expect((feats[0].getStyle() as Style[])[0]).toBe(start);

    manager.dispose();
  });

  it('falls back to finish style for collapsed when only finish is set', () => {
    const { map, parentLayer, api } = createTestSetup();
    const finish = markerStyle('red');
    const manager = new StartFinishDecorationManager({
      map, parentLayer, parentApi: api, config: { finish },
    });

    api.setModels([{ id: 'l1', coords: [[0, 0], [10, 0], [0, 0]] }]);
    flushRAF();

    const feats = sfFeatures(map);
    expect(feats.length).toBe(1);
    expect((feats[0].getStyle() as Style[])[0]).toBe(finish);

    manager.dispose();
  });

  it('treats a closed loop (last coord == first coord) as collapsed', () => {
    const { map, parentLayer, api } = createTestSetup();
    const manager = new StartFinishDecorationManager({
      map, parentLayer, parentApi: api,
      config: { start: markerStyle('green'), finish: markerStyle('red') },
    });

    // closed ring
    api.setModels([{ id: 'loop', coords: [[0, 0], [100, 0], [100, 100], [0, 0]] }]);
    flushRAF();

    expect(sfFeatures(map).length).toBe(1);

    manager.dispose();
  });

  it('uses whole-geometry first/last for MultiLineString (one start + one finish)', () => {
    const { map } = createTestSetup();
    const ctx = createMapContext(map, {});

    const multiDescriptor: VectorLayerDescriptor<LineModel, MultiLineString, { w: number }> = {
      id: 'multi',
      zIndex: 5,
      feature: {
        id: (m) => m.id,
        geometry: {
          fromModel: (m) => new MultiLineString([m.coords, m.coords.map((c) => [c[0] + 500, c[1]])]),
          applyGeometryToModel: (prev) => prev,
        },
        style: { base: () => ({ w: 1 }), render: () => new Style() },
      },
    };

    const multiSource = new VectorSource<MultiLineString>();
    const multiParent = new VectorLayer({ source: multiSource, zIndex: 5 });
    map.addLayer(multiParent);
    const multiApi = new PlainVectorLayer({
      descriptor: multiDescriptor as any,
      layer: multiParent,
      source: multiSource as any,
      ctx,
      scheduleInvalidate: () => {},
    });

    const manager = new StartFinishDecorationManager({
      map, parentLayer: multiParent, parentApi: multiApi,
      config: { start: markerStyle('green'), finish: markerStyle('red') },
    });

    // setModels passes coords [[0,0],[200,0]] as sub-line A; the descriptor's fromModel produces sub-line B via coords.map(c=>[c[0]+500,c[1]]) → [[500,0],[700,0]]
    multiApi.setModels([{ id: 'ml1', coords: [[0, 0], [200, 0]] }]);
    flushRAF();

    const sf = map.getLayers().getArray().find((l) => l.get('id') === '__decoration_start_finish') as VectorLayer;
    const feats = (sf.getSource() as VectorSource<Point>).getFeatures();
    expect(feats.length).toBe(2);
    const startF = feats.find((f) => f.getId() === '__startfinish_start_0')!;
    const finishF = feats.find((f) => f.getId() === '__startfinish_finish_0')!;
    expect((startF.getGeometry() as Point).getCoordinates()).toEqual([0, 0]);    // first of first sub-line
    expect((finishF.getGeometry() as Point).getCoordinates()).toEqual([700, 0]); // last of last sub-line

    manager.dispose();
  });

  it('ignores non-line geometries', () => {
    const { map, parentLayer, source, api } = createTestSetup();
    const manager = new StartFinishDecorationManager({
      map, parentLayer, parentApi: api,
      config: { start: markerStyle('green'), finish: markerStyle('red') },
    });

    // Inject a Point feature directly into the parent source, then trigger a rebuild.
    source.addFeature(new Feature(new Point([0, 0])) as any);
    map.dispatchEvent('moveend');
    flushRAF();

    expect(sfFeatures(map).length).toBe(0);

    manager.dispose();
  });

  it('renders markers for each parent feature with unique ids', () => {
    const { map, parentLayer, api } = createTestSetup();
    const manager = new StartFinishDecorationManager({
      map, parentLayer, parentApi: api,
      config: { start: markerStyle('green'), finish: markerStyle('red') },
    });

    api.setModels([
      { id: 'l1', coords: [[0, 0], [100, 0]] },
      { id: 'l2', coords: [[0, 50], [100, 50]] },
    ]);
    flushRAF();

    const ids = sfFeatures(map).map((f) => f.getId()).sort();
    expect(ids).toEqual([
      '__startfinish_finish_0',
      '__startfinish_finish_1',
      '__startfinish_start_0',
      '__startfinish_start_1',
    ]);

    manager.dispose();
  });

  it('clears markers when parent has no features', () => {
    const { map, parentLayer, api } = createTestSetup();
    const manager = new StartFinishDecorationManager({
      map, parentLayer, parentApi: api,
      config: { start: markerStyle('green'), finish: markerStyle('red') },
    });

    api.setModels([{ id: 'l1', coords: [[0, 0], [200, 0]] }]);
    flushRAF();
    expect(sfFeatures(map).length).toBe(2);

    api.clear();
    flushRAF();
    expect(sfFeatures(map).length).toBe(0);

    manager.dispose();
  });

  it('syncs visibility with parent layer', () => {
    const { map, parentLayer, api } = createTestSetup();
    const manager = new StartFinishDecorationManager({
      map, parentLayer, parentApi: api,
      config: { start: markerStyle('green'), finish: markerStyle('red') },
    });

    api.setModels([{ id: 'l1', coords: [[0, 0], [200, 0]] }]);
    flushRAF();

    parentLayer.setVisible(false);
    expect(sfLayer(map).getVisible()).toBe(false);

    parentLayer.setVisible(true);
    expect(sfLayer(map).getVisible()).toBe(true);

    manager.dispose();
  });

  it('removes internal layer on dispose', () => {
    const { map, parentLayer, api } = createTestSetup();
    const manager = new StartFinishDecorationManager({
      map, parentLayer, parentApi: api,
      config: { start: markerStyle('green') },
    });

    const layerCount = map.getLayers().getLength();
    manager.dispose();
    expect(map.getLayers().getLength()).toBe(layerCount - 1);
  });

  it('cancels a pending RAF on dispose', () => {
    const { map, parentLayer, api } = createTestSetup();
    const manager = new StartFinishDecorationManager({
      map, parentLayer, parentApi: api, config: { start: markerStyle('green') },
    });

    api.setModels([{ id: 'l1', coords: [[0, 0], [100, 0]] }]); // queues a RAF via scheduleUpdate
    manager.dispose();                                          // must cancel before it fires

    expect(window.cancelAnimationFrame).toHaveBeenCalled();
  });

  it('syncs opacity with parent layer on rebuild', () => {
    const { map, parentLayer, api } = createTestSetup();
    const manager = new StartFinishDecorationManager({
      map, parentLayer, parentApi: api,
      config: { start: markerStyle('green'), finish: markerStyle('red') },
    });

    api.setModels([{ id: 'l1', coords: [[0, 0], [200, 0]] }]);
    flushRAF();

    parentLayer.setOpacity(0.5);
    map.dispatchEvent('moveend'); // triggers rebuild → syncOpacity
    flushRAF();

    expect(sfLayer(map).getOpacity()).toBe(0.5);

    manager.dispose();
  });
});
