import type OlMap from 'ol/Map';
import type Layer from 'ol/layer/Layer';

import { BASE_LAYERS_ZINDEX_FLOOR } from '../public/types';
import type { BaseLayerDefinition, BaseLayersApi, Unsubscribe } from '../public/types';

/**
 * Конфигурация base-слоёв (структурно совпадает с MapSchema['baseLayers']).
 */
export type BaseLayersConfig = {
  definitions: readonly BaseLayerDefinition[];
  initial: string;
};

/**
 * Владение base-слоями карты: монтирование initial-подложки, переключение,
 * очистка. Публичный контракт — BaseLayersApi (ctx.baseLayers).
 */
export class BaseLayersManager implements BaseLayersApi {
  private readonly defs = new Map<string, BaseLayerDefinition>();
  private layers: Layer[] = [];
  private currentId: string;
  private readonly subscribers = new Set<(id: string) => void>();
  private disposed = false;

  constructor(private readonly map: OlMap, config: BaseLayersConfig) {
    config.definitions.forEach((def) => {
      if (this.defs.has(def.id)) {
        throw new Error(`[baseLayers] duplicate definition id "${def.id}"`);
      }
      this.defs.set(def.id, def);
    });
    const initial = this.defs.get(config.initial);
    if (!initial) {
      throw new Error(
        `[baseLayers] initial id "${config.initial}" is not present in definitions`,
      );
    }
    this.currentId = config.initial;
    this.mount(initial.create());
  }

  /**
   * Сменить подложку (create-then-swap). Текущий id — тихий no-op;
   * неизвестный id — no-op + console.warn; исключение из фабрики
   * пропагируется, карта остаётся на прежней подложке.
   * После dispose — тихий no-op.
   */
  set(id: string): void {
    if (this.disposed || id === this.currentId) return;
    const def = this.defs.get(id);
    if (!def) {
      console.warn(`[baseLayers] unknown base layer id "${id}" — ignored`);
      return;
    }
    const next = def.create(); // бросила — карта не тронута
    this.unmount();
    this.mount(next);
    this.currentId = id;
    this.subscribers.forEach((cb) => cb(id));
  }

  /** id текущей подложки. */
  current(): string {
    return this.currentId;
  }

  /**
   * Подписка на смену подложки. Зовётся синхронно после успешного set,
   * не зовётся на no-op. После dispose возвращает пустую отписку.
   */
  onChange(cb: (id: string) => void): Unsubscribe {
    if (this.disposed) return () => {};
    this.subscribers.add(cb);
    return () => this.subscribers.delete(cb);
  }

  /** Снять base-слои с карты и очистить подписчиков. Повторный вызов — no-op. */
  dispose(): void {
    if (this.disposed) return;
    this.unmount();
    this.subscribers.clear();
    this.disposed = true;
  }

  private mount(layers: Layer[]): void {
    layers.forEach((layer, i) => {
      layer.setZIndex(BASE_LAYERS_ZINDEX_FLOOR + i);
      this.map.addLayer(layer);
    });
    this.layers = layers;
  }

  private unmount(): void {
    this.layers.forEach((layer) => this.map.removeLayer(layer));
    this.layers = [];
  }
}
