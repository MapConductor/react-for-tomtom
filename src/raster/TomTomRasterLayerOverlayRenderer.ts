import type { LayerSpecification } from 'maplibre-gl';
import {
  type MapCameraPosition,
  type RasterLayerAddParams,
  type RasterLayerChangeParams,
  type RasterLayerEntity,
  type RasterLayerOverlayRenderer,
  type RasterLayerState,
} from '@mapconductor/js-sdk-core';
import {
  bringMarkerLayersToFront,
  createRasterSource,
  forgetOverlayStackKey,
  MARKER_TILES_LAYER_ID,
  POLYGON_TILES_LAYER_ID,
  POLYLINE_TILES_LAYER_ID,
  CIRCLE_TILES_LAYER_ID,
  moveLayerToStackPlace,
  overlayLayerBeforeId,
  overlayStackKeyOf,
  rememberOverlayStackKey,
  removeLayerIfExists,
  removeSourceIfExists,
} from '../helpers';
import { TomTomMapViewHolder } from '../TomTomMapViewHolder';

/** GL のソース／レイヤー ID の対。android-sdk の TomTomRasterLayerHandle と同一。 */
export interface TomTomRasterLayerHandle {
  readonly sourceId: string;
  readonly layerId: string;
}

/**
 * android-sdk と同じく汎用 RasterLayerController が駆動する OverlayRenderer 実装。
 * onAdd/onChange/onRemove でネイティブ GL のソース・レイヤーを操作する。スタイルが
 * まだ編集できない場合はハンドルだけ返し、スタイル (再)読み込み後に controller.resync()
 * で貼り直す。
 */
export class TomTomRasterLayerOverlayRenderer
  implements RasterLayerOverlayRenderer<TomTomRasterLayerHandle>
{
  constructor(
    readonly holder: TomTomMapViewHolder,
    private readonly canEditStyle: () => boolean,
  ) {}

  private sourceId(id: string): string {
    return `mc-raster-src-${id}`;
  }

  private layerId(id: string): string {
    return `mc-raster-lyr-${id}`;
  }

  async onAdd(data: RasterLayerAddParams[]): Promise<(TomTomRasterLayerHandle | null)[]> {
    this.flushPendingRemovals();
    const handles = data.map((params) => this.addLayer(params.state));
    bringMarkerLayersToFront(this.holder.map);
    return handles;
  }

  async onChange(
    data: RasterLayerChangeParams<TomTomRasterLayerHandle>[],
  ): Promise<(TomTomRasterLayerHandle | null)[]> {
    this.flushPendingRemovals();
    const handles = data.map((params) => {
      const { prev } = params;
      const next = params.current.state;
      // `prev.state` is the same object as `next` once it has been changed in
      // place, so compare the fingerprint taken when the layer was last drawn.
      if (prev.fingerPrint.source !== params.current.fingerPrint.source) {
        // Replaced, not removed: the new layer keeps the old one's place among equal zIndexes.
        this.removeLayer(prev.layer, { keepStackPlace: true });
        return this.addLayer(next);
      }
      this.updateLayer(prev.layer, next);
      if (prev.state.zIndex !== next.zIndex && prev.layer.layerId !== MARKER_TILES_LAYER_ID && prev.layer.layerId !== POLYGON_TILES_LAYER_ID && prev.layer.layerId !== POLYLINE_TILES_LAYER_ID && prev.layer.layerId !== CIRCLE_TILES_LAYER_ID && this.canEditStyle()) {
        moveLayerToStackPlace(this.holder.map, prev.layer.layerId, this.stackKey(prev.layer.layerId, next));
      }
      return prev.layer;
    });
    bringMarkerLayersToFront(this.holder.map);
    return handles;
  }

  async onRemove(data: RasterLayerEntity<TomTomRasterLayerHandle>[]): Promise<void> {
    this.flushPendingRemovals();
    for (const entity of data) this.removeLayer(entity.layer);
    bringMarkerLayersToFront(this.holder.map);
  }

  async onCameraChanged(_mapCameraPosition: MapCameraPosition): Promise<void> {}

  async onPostProcess(): Promise<void> {
    this.flushPendingRemovals();
  }

  private addLayer(state: RasterLayerState): TomTomRasterLayerHandle {
    const handle: TomTomRasterLayerHandle = {
      sourceId: this.sourceId(state.id),
      layerId: this.layerId(state.id),
    };
    if (!this.canEditStyle()) return handle;
    // Only cancel a deferred removal once we can actually add the layer. Doing
    // this while the style is unavailable loses a pending source replacement,
    // so resync() would keep the old source/tiles instead of applying the new one.
    this.pendingRemovals = this.pendingRemovals.filter((h) => h.layerId !== handle.layerId);

    if (!this.holder.map.getSource(handle.sourceId)) {
      this.holder.map.addSource(handle.sourceId, createRasterSource(state.source));
    }
    const opacity = state.visible ? state.opacity : 0;
    if (!this.holder.map.getLayer(handle.layerId)) {
      this.holder.map.addLayer(
        {
          id: handle.layerId,
          type: 'raster',
          source: handle.sourceId,
          paint: { 'raster-opacity': opacity },
        } as LayerSpecification,
        this.beforeId(handle.layerId, state),
      );
    } else {
      this.holder.map.setPaintProperty(handle.layerId, 'raster-opacity', opacity);
    }
    return handle;
  }

  /** This raster's place in the overlay stack: the lowest band, ordered by zIndex. */
  private stackKey(layerId: string, state: RasterLayerState) {
    return rememberOverlayStackKey(this.holder.map, layerId, 'rasterLayer', state.zIndex);
  }

  /**
   * Under every other overlay (the raster band is the lowest), and under the basemap's labels,
   * whichever comes first. Marker, polygon, circle and polyline tiles are drawn as a raster but
   * belong with the markers, the polygons, the circles and the polylines, and are not imagery: they
   * do not go under the labels either
   * (under the first label the polygon tiles can end up beneath the style's opaque fills).
   */
  private beforeId(layerId: string, state: RasterLayerState): string | undefined {
    if (layerId === MARKER_TILES_LAYER_ID || layerId === POLYGON_TILES_LAYER_ID || layerId === POLYLINE_TILES_LAYER_ID || layerId === CIRCLE_TILES_LAYER_ID) {
      return overlayLayerBeforeId(this.holder.map, overlayStackKeyOf(this.holder.map, layerId)!);
    }
    const stack = overlayLayerBeforeId(this.holder.map, this.stackKey(layerId, state));
    const label = this.firstBasemapLabelLayerId();
    if (label == null) return stack;
    if (stack == null) return label;
    const layers = this.holder.map.getStyle?.()?.layers?.map((layer) => layer.id) ?? [];
    return layers.indexOf(label) < layers.indexOf(stack) ? label : stack;
  }

  /**
   * The style's first label layer, so a raster overlay can go under it.
   *
   * Appended at the top of the style instead, a raster overlay covers the
   * place names, road names and shields the style draws -- a vector tile
   * layer's own roads run straight through them, which is what "the labels
   * are under the lines" looks like. Every raster overlay has the same
   * problem, so the rule lives here rather than in each of them.
   *
   * Our own layers are skipped: markers are a symbol layer too, and anchoring
   * to them would put the raster back above the labels.
   */
  private firstBasemapLabelLayerId(): string | undefined {
    const layers = this.holder.map.getStyle?.()?.layers;
    if (!layers) return undefined;
    const anchor = layers.find((layer) => layer.type === 'symbol' && !isOurLayerId(layer.id));
    return anchor?.id;
  }

  private updateLayer(handle: TomTomRasterLayerHandle, state: RasterLayerState): void {
    if (!this.canEditStyle()) return;
    if (!this.holder.map.getLayer(handle.layerId)) return;
    this.holder.map.setPaintProperty(handle.layerId, 'raster-opacity', state.visible ? state.opacity : 0);
  }

  /**
   * スタイル再読込中に頼まれた削除の保留分。
   *
   * 追加は「ハンドルだけ返して resync が貼り直す」で済むが、削除は manager から
   * 先に消えるため resync では拾えない。黙って捨てると、スタイル差分適用で
   * 生き残った GL レイヤが画面に残り続ける（RasterLayer ページで選んだレリーフが
   * GeoJSON Layer ページにも出る、という形で顕在化した）。ここで保留しておき、
   * スタイルが編集可能になった最初の操作でまとめて消す。
   */
  private pendingRemovals: TomTomRasterLayerHandle[] = [];

  private flushPendingRemovals(): void {
    if (this.pendingRemovals.length === 0 || !this.canEditStyle()) return;
    for (const handle of this.pendingRemovals.splice(0)) {
      removeLayerIfExists(this.holder.map, handle.layerId);
      removeSourceIfExists(this.holder.map, handle.sourceId);
    }
  }

  private removeLayer(handle: TomTomRasterLayerHandle, { keepStackPlace = false } = {}): void {
    if (!keepStackPlace) forgetOverlayStackKey(this.holder.map, handle.layerId);
    if (!this.canEditStyle()) {
      this.pendingRemovals.push(handle);
      return;
    }
    removeLayerIfExists(this.holder.map, handle.layerId);
    removeSourceIfExists(this.holder.map, handle.sourceId);
  }
}

/** True for layers this SDK adds, as opposed to the style's own. */
function isOurLayerId(id: string): boolean {
  return id.startsWith('mc-');
}
