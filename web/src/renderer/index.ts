import type { MapNode, MapView, RewardState, MapStyle, LngLat } from "../../../src/types.ts";

export interface Overlay {
  path: string[];
  emphasis: string[];
}
export interface Camera {
  center: LngLat;
  zoom: number;
}
export interface RenderData {
  overlay?: Overlay;
  layout: GeoJSON.FeatureCollection;
  view: MapView;
  rewards: RewardState;
  style: MapStyle;
}
export interface MapRenderer {
  mount(container: HTMLElement): void;
  setData(data: RenderData): void;
  select(id: string | null, neighbors?: MapNode[]): void;
  flyTo(id: string): void;
  onSelect(handler: (id: string | null) => void): void;
  onRegion(handler: (id: string) => void): void;
  onError(handler: () => void): void;
  camera(): Camera | undefined;
  fit(ids: string[]): void;
  onZoom(handler: (zoom: number) => void): void;
  navigate(center?: LngLat, zoom?: number): void;
  zoomBy(delta: number): void;
  destroy(): void;
}
export { createRenderer } from "./maplibre.ts";
