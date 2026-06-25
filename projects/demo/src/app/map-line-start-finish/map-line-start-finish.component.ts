import { Component, NgZone } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { LineString } from 'ol/geom';
import { fromLonLat } from 'ol/proj';
import Icon from 'ol/style/Icon';
import Stroke from 'ol/style/Stroke';
import Style from 'ol/style/Style';
import type {
  MapContext,
  StartFinishDecoration,
  VectorLayerApi,
  VectorLayerDescriptor,
} from '../../../../lib/src/lib/map-framework';
import { MapHostComponent, MapHostConfig } from '../shared/map-host/map-host.component';
import { DemoHeaderComponent } from '../shared/demo-header/demo-header.component';

type LineModel = { id: string; coordinates: [number, number][] };
type LineStyleOpts = { color: string; width: number };

const ROUTE_COORDINATES: [number, number][] = [
  [27.4745, 53.9130],
  [27.5060, 53.9110],
  [27.5350, 53.9050],
  [27.5619, 53.9023],
  [27.5900, 53.9080],
  [27.6150, 53.9150],
  [27.6400, 53.9100],
];

const svgIcon = (svg: string): string =>
  'data:image/svg+xml;utf8,' + encodeURIComponent(svg);

const START_ICON = svgIcon(
  '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24">' +
    '<circle cx="12" cy="12" r="9" fill="#16a34a" stroke="#ffffff" stroke-width="2"/></svg>',
);
const FINISH_ICON = svgIcon(
  '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24">' +
    '<rect x="3" y="3" width="18" height="18" rx="3" fill="#dc2626" stroke="#ffffff" stroke-width="2"/></svg>',
);
const COLLAPSED_ICON = svgIcon(
  '<svg xmlns="http://www.w3.org/2000/svg" width="26" height="26">' +
    '<circle cx="13" cy="13" r="10" fill="#7c3aed" stroke="#ffffff" stroke-width="2"/></svg>',
);

@Component({
  selector: 'app-map-line-start-finish',
  standalone: true,
  imports: [CommonModule, FormsModule, MapHostComponent, DemoHeaderComponent],
  templateUrl: './map-line-start-finish.component.html',
  styleUrl: './map-line-start-finish.component.scss',
})
export class MapLineStartFinishComponent {
  closed = false;
  layerVisible = true;

  private lineApi?: VectorLayerApi<LineModel, LineString>;

  private readonly startFinishConfig: StartFinishDecoration = {
    start: new Style({ image: new Icon({ src: START_ICON, anchor: [0.5, 0.5] }) }),
    finish: new Style({ image: new Icon({ src: FINISH_ICON, anchor: [0.5, 0.5] }) }),
    collapsed: new Style({ image: new Icon({ src: COLLAPSED_ICON, anchor: [0.5, 0.5] }) }),
  };

  readonly mapConfig: MapHostConfig<readonly VectorLayerDescriptor<any, any, any, any>[]> = {
    schema: {
      layers: [
        {
          id: 'line',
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
            decorations: {
              startFinish: this.startFinishConfig,
            },
          },
        },
      ],
    },
    view: { centerLonLat: [27.5619, 53.9023], zoom: 12 },
    osm: true,
  };

  constructor(private readonly zone: NgZone) {}

  onReady(ctx: MapContext): void {
    this.lineApi = ctx.layers['line'] as VectorLayerApi<LineModel, LineString>;
    this.lineApi.setModels(this.buildModels());
  }

  toggleClosed(): void {
    this.closed = !this.closed;
    this.zone.runOutsideAngular(() => {
      this.lineApi?.setModels(this.buildModels());
    });
  }

  toggleLayerVisible(): void {
    this.layerVisible = !this.layerVisible;
    this.lineApi?.setVisible(this.layerVisible);
  }

  private buildModels(): LineModel[] {
    const coordinates = this.closed
      ? [...ROUTE_COORDINATES, ROUTE_COORDINATES[0]]
      : ROUTE_COORDINATES;
    return [{ id: 'route', coordinates }];
  }
}
