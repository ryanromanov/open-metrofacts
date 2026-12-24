export interface Spot { lat: number; lon: number }

const RADIUS = 3958.8;
const RAD = Math.PI / 180;

/** Straight-line miles between two places. */
export function milesBetween(a: Spot, b: Spot): number {
  const h = Math.sin(((b.lat - a.lat) * RAD) / 2) ** 2 + Math.cos(a.lat * RAD) * Math.cos(b.lat * RAD) * Math.sin(((b.lon - a.lon) * RAD) / 2) ** 2;
  return 2 * RADIUS * Math.asin(Math.sqrt(h));
}

/** A circle as a closed ring of [lon, lat] points, for drawing on a map. */
export function circle(center: Spot, miles: number, points = 120): [number, number][] {
  const reach = miles / RADIUS;
  const lat = center.lat * RAD;
  const ring = Array.from({ length: points }, (_, i): [number, number] => {
    const bearing = (2 * Math.PI * i) / points;
    const to = Math.asin(Math.sin(lat) * Math.cos(reach) + Math.cos(lat) * Math.sin(reach) * Math.cos(bearing));
    const east = Math.atan2(Math.sin(bearing) * Math.sin(reach) * Math.cos(lat), Math.cos(reach) - Math.sin(lat) * Math.sin(to));
    return [center.lon + east / RAD, to / RAD];
  });
  return [...ring, ring[0]!];
}
