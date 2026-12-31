import { TomTomViewStateInterface } from '@mapconductor/js-for-tomtom';
export { TomTomConfig, TomTomDesign, TomTomMapDesignType, TomTomProvider, TomTomViewController, ZoomAltitudeConverter } from '@mapconductor/js-for-tomtom';
import React from 'react';
import { MapViewBaseProps, GeoRectBounds, MarkerTilingOptions, PolylineTilingOptions, CircleTilingOptions } from '@mapconductor/js-sdk-core';
export { useTomTomViewState } from './state.js';
export { TomTomViewState, TomTomViewStateInterface } from '@mapconductor/js-for-tomtom/state';

interface TomTomMapViewProps extends MapViewBaseProps<TomTomViewStateInterface> {
    maxZoom?: number;
    minZoom?: number;
    /** Restricts panning/zooming so the viewport cannot leave this rectangle. */
    restrictBounds?: GeoRectBounds;
    containerStyle?: React.CSSProperties;
    onError?: (error: Error) => void;
    children?: React.ReactNode;
    markerTilingOptions?: MarkerTilingOptions;
    /**
     * When to draw polylines as raster tiles ({@link PolylineTilingOptions.Default} if omitted).
     * Read when the map is created; a later value applies from the next time the polylines are
     * handed to the map.
     */
    polylineTilingOptions?: PolylineTilingOptions;
    /**
     * When to draw circles as raster tiles ({@link CircleTilingOptions.Default} if omitted).
     * Read when the map is created; a later value applies from the next time the circles are
     * handed to the map.
     */
    circleTilingOptions?: CircleTilingOptions;
}
declare function TomTomMapView(props: TomTomMapViewProps): React.JSX.Element;
declare function TomTomMapView2D(props: TomTomMapViewProps): React.JSX.Element;

export { TomTomMapView, TomTomMapView2D };
export type { TomTomMapViewProps };
