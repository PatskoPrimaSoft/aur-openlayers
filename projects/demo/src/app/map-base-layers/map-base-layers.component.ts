import { Component } from '@angular/core';
import { CommonModule } from '@angular/common';
import { Point } from 'ol/geom';
import { fromLonLat } from 'ol/proj';
import TileLayer from 'ol/layer/Tile';
import OSM from 'ol/source/OSM';
import XYZ from 'ol/source/XYZ';
import CircleStyle from 'ol/style/Circle';
import Fill from 'ol/style/Fill';
import Stroke from 'ol/style/Stroke';
import Style from 'ol/style/Style';
import type {
  BaseLayerDefinition,
  MapContext,
  VectorLayerApi,
  VectorLayerDescriptor,
} from '../../../../lib/src/lib/map-framework';
import { MapHostComponent, MapHostConfig } from '../shared/map-host/map-host.component';
import { DemoHeaderComponent } from '../shared/demo-header/demo-header.component';

type PortModel = { id: string; name: string; lonLat: [number, number] };
type PointStyleOpts = { color: string };

const PORTS: PortModel[] = [
  { id: 'gdansk', name: 'Гданьск', lonLat: [18.6466, 54.352] },
  { id: 'gdynia', name: 'Гдыня', lonLat: [18.5305, 54.5189] },
  { id: 'hel', name: 'Хель', lonLat: [18.8009, 54.6081] },
];

const BASE_LAYER_DEFINITIONS: BaseLayerDefinition[] = [
  { id: 'osm', create: () => [new TileLayer({ source: new OSM() })] },
  {
    id: 'topo',
    create: () => [
      new TileLayer({
        source: new XYZ({
          url: 'https://tile.opentopomap.org/{z}/{x}/{y}.png',
          attributions: '© OpenTopoMap (CC-BY-SA)',
        }),
      }),
    ],
  },
  {
    // Составная подложка: базовая карта + прозрачный seamark-оверлей.
    id: 'sea',
    create: () => [
      new TileLayer({ source: new OSM() }),
      new TileLayer({
        source: new XYZ({
          url: 'https://tiles.openseamap.org/seamark/{z}/{x}/{y}.png',
          attributions: '© OpenSeaMap',
        }),
      }),
    ],
  },
];

@Component({
  selector: 'app-map-base-layers',
  standalone: true,
  imports: [CommonModule, MapHostComponent, DemoHeaderComponent],
  templateUrl: './map-base-layers.component.html',
  styleUrl: './map-base-layers.component.scss',
})
export class MapBaseLayersComponent {
  readonly options = [
    { id: 'osm', label: 'OSM' },
    { id: 'topo', label: 'Топографическая' },
    { id: 'sea', label: 'Морская (OSM + seamark)' },
  ];

  currentId = 'osm';

  private ctx?: MapContext;

  readonly mapConfig: MapHostConfig<readonly VectorLayerDescriptor<any, any, any, any>[]> = {
    schema: {
      layers: [
        {
          id: 'ports',
          zIndex: 1,
          feature: {
            id: (m: PortModel) => m.id,
            geometry: {
              fromModel: (m: PortModel) => new Point(fromLonLat(m.lonLat)),
              applyGeometryToModel: (prev: PortModel) => prev,
            },
            style: {
              base: (): PointStyleOpts => ({ color: '#2563eb' }),
              render: (opts: PointStyleOpts) =>
                new Style({
                  image: new CircleStyle({
                    radius: 7,
                    fill: new Fill({ color: opts.color }),
                    stroke: new Stroke({ color: '#ffffff', width: 2 }),
                  }),
                }),
            },
          },
        },
      ],
      baseLayers: {
        definitions: BASE_LAYER_DEFINITIONS,
        initial: 'osm',
      },
    },
    view: { centerLonLat: [18.65, 54.45], zoom: 10 },
  };

  onReady(ctx: MapContext): void {
    this.ctx = ctx;
    this.currentId = ctx.baseLayers!.current();
    ctx.baseLayers!.onChange((id) => (this.currentId = id));
    (ctx.layers['ports'] as VectorLayerApi<PortModel, Point>).setModels(PORTS);
  }

  select(id: string): void {
    this.ctx?.baseLayers?.set(id);
  }
}
