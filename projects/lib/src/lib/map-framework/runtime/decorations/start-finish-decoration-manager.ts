import Feature from 'ol/Feature';
import { LineString, MultiLineString, Point } from 'ol/geom';
import type Geometry from 'ol/geom/Geometry';
import VectorLayer from 'ol/layer/Vector';
import VectorSource from 'ol/source/Vector';
import type OlMap from 'ol/Map';
import type Style from 'ol/style/Style';
import type { EventsKey } from 'ol/events';
import { unByKey } from 'ol/Observable';

import type { StartFinishDecoration, Unsubscribe, VectorLayerApi } from '../../public/types';

/** Creates a point Feature at `coord` with the given style and id. */
function makePoint(coord: number[], style: Style | Style[], id: string): Feature<Point> {
  const f = new Feature<Point>({ geometry: new Point(coord) });
  f.setId(id);
  f.setStyle(Array.isArray(style) ? style : [style]);
  return f;
}

export type StartFinishDecorationManagerOptions = {
  map: OlMap;
  parentLayer: VectorLayer;
  parentApi: VectorLayerApi<any, any>;
  config: StartFinishDecoration;
};

export class StartFinishDecorationManager {
  private readonly source = new VectorSource<Point>();
  private readonly layer: VectorLayer;
  private readonly config: StartFinishDecoration;
  private readonly map: OlMap;
  private readonly parentLayer: VectorLayer;
  private readonly parentApi: VectorLayerApi<any, any>;
  private readonly moveEndKey: EventsKey;
  private readonly visibilityKey: EventsKey;
  private readonly unsubCollection: Unsubscribe;
  private readonly unsubChanges: Unsubscribe | undefined;
  private rafId: number | null = null;

  constructor(options: StartFinishDecorationManagerOptions) {
    this.config = options.config;
    this.map = options.map;
    this.parentLayer = options.parentLayer;
    this.parentApi = options.parentApi;

    const parentZ = this.parentLayer.getZIndex() ?? 0; // ?? 0 mirrors BufferDecorationManager: layers without explicit zIndex default to 0, so decoration sits at parentZ + 3
    this.layer = new VectorLayer({
      source: this.source,
      zIndex: parentZ + 3,
    });
    this.layer.set('id', '__decoration_start_finish');
    this.map.addLayer(this.layer);

    this.syncVisibility();
    this.syncOpacity();

    this.visibilityKey = this.parentLayer.on('change:visible', () => {
      this.syncVisibility();
      if (this.parentLayer.getVisible()) {
        this.scheduleUpdate();
      }
    });
    this.moveEndKey = this.map.on('moveend', () => this.scheduleUpdate());

    this.unsubCollection = this.parentApi.onModelsCollectionChanged(() => this.scheduleUpdate());
    this.unsubChanges = this.parentApi.onModelsChanged?.(() => this.scheduleUpdate());
  }

  private scheduleUpdate(): void {
    if (this.rafId !== null) return;
    this.rafId = requestAnimationFrame(() => {
      this.rafId = null;
      this.rebuild();
    });
  }

  private rebuild(): void {
    this.syncVisibility();
    this.syncOpacity();

    if (!this.parentLayer.getVisible()) {
      this.source.clear();
      return;
    }

    const parentSource = this.parentLayer.getSource() as VectorSource<Geometry> | null;
    if (!parentSource) {
      this.source.clear();
      return;
    }

    const { start, finish, collapsed } = this.config;
    const features: Feature<Point>[] = [];

    parentSource.getFeatures().forEach((feature, i) => {
      const geom = feature.getGeometry();
      if (!geom) return;
      if (!(geom instanceof LineString) && !(geom instanceof MultiLineString)) return;

      const first = geom.getFirstCoordinate();
      const last = geom.getLastCoordinate();
      if (!first || !last || first.length < 2 || last.length < 2) return;

      const isCollapsed = first[0] === last[0] && first[1] === last[1];
      if (isCollapsed) {
        const style = collapsed ?? start ?? finish;
        if (style) features.push(makePoint(first, style, `__startfinish_collapsed_${i}`));
        return;
      }

      if (start) features.push(makePoint(first, start, `__startfinish_start_${i}`));
      if (finish) features.push(makePoint(last, finish, `__startfinish_finish_${i}`));
    });

    this.source.clear();
    if (features.length > 0) {
      this.source.addFeatures(features);
    }
  }

  private syncVisibility(): void {
    this.layer.setVisible(this.parentLayer.getVisible());
  }

  private syncOpacity(): void {
    this.layer.setOpacity(this.parentLayer.getOpacity());
  }

  dispose(): void {
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    unByKey(this.moveEndKey);
    unByKey(this.visibilityKey);
    this.unsubCollection();
    this.unsubChanges?.();
    this.map.removeLayer(this.layer);
  }
}
