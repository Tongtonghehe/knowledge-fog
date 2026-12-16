declare module "d3-geo-voronoi" {
  export function geoVoronoi(sites: [number, number][]): {
    polygons(): GeoJSON.FeatureCollection<GeoJSON.Polygon>;
  };
}
