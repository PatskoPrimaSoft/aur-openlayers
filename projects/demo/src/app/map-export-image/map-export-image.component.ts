import { Component } from '@angular/core';
import { CommonModule } from '@angular/common';
import { LineString } from 'ol/geom';
import { fromLonLat } from 'ol/proj';
import Stroke from 'ol/style/Stroke';
import Style from 'ol/style/Style';
import type {
  MapContext,
  VectorLayerApi,
  VectorLayerDescriptor,
} from '../../../../lib/src/lib/map-framework';
import { MapHostComponent, MapHostConfig } from '../shared/map-host/map-host.component';
import { DemoHeaderComponent } from '../shared/demo-header/demo-header.component';

type LineModel = { id: string; coordinates: [number, number][] };
type LineStyleOpts = { color: string; width: number };

const ROUTE_COORDINATES: [number, number][] = [
  [27.4745, 53.913],
  [27.506, 53.911],
  [27.535, 53.905],
  [27.5619, 53.9023],
  [27.59, 53.908],
  [27.615, 53.915],
];

@Component({
  selector: 'app-map-export-image',
  standalone: true,
  imports: [CommonModule, MapHostComponent, DemoHeaderComponent],
  templateUrl: './map-export-image.component.html',
  styleUrl: './map-export-image.component.scss',
})
export class MapExportImageComponent {
  exporting = false;
  imageUrl: string | null = null;

  private ctx?: MapContext;

  readonly mapConfig: MapHostConfig<readonly VectorLayerDescriptor<any, any, any, any>[]> = {
    schema: {
      layers: [
        {
          id: 'route',
          zIndex: 1,
          feature: {
            id: (m: LineModel) => m.id,
            geometry: {
              fromModel: (m: LineModel) =>
                new LineString(m.coordinates.map(([lng, lat]) => fromLonLat([lng, lat]))),
              applyGeometryToModel: (prev: LineModel) => prev,
            },
            style: {
              base: (): LineStyleOpts => ({ color: '#2563eb', width: 4 }),
              render: (opts: LineStyleOpts) =>
                new Style({ stroke: new Stroke({ color: opts.color, width: opts.width }) }),
            },
          },
        },
      ],
    },
    view: { centerLonLat: [27.5619, 53.9023], zoom: 12 },
    osm: true,
  };

  onReady(ctx: MapContext): void {
    this.ctx = ctx;
    (ctx.layers['route'] as VectorLayerApi<LineModel, LineString>).setModels([
      { id: 'route', coordinates: ROUTE_COORDINATES },
    ]);
  }

  async exportView(): Promise<void> {
    if (!this.ctx || this.exporting) return;
    this.exporting = true;
    try {
      this.imageUrl = await this.ctx.exportImage({
        size: [800, 600],
        format: 'image/jpeg',
        background: '#ffffff',
      });
    } finally {
      this.exporting = false;
    }
  }
}
