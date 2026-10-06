import type { SearchCard } from "../modules/search/types.js";
export type PixelCluster = {
  cards: SearchCard[];
  coordinate: [number, number];
  coincident: boolean;
};
/** Cluster screen pixels; preserve every Source coordinate and opportunity identity. */
export function clusterCards(
  cards: SearchCard[],
  project: (coordinate: [number, number]) => { x: number; y: number },
  radius = 44,
): PixelCluster[] {
  const clusters: { group: PixelCluster; x: number; y: number }[] = [],
    grid = new Map<string, number[]>();
  for (const card of [...cards].sort((a, b) => a.id.localeCompare(b.id))) {
    const location = card.location;
    if (location?.latitude == null || location.longitude == null) continue;
    const coordinate: [number, number] = [
        location.longitude,
        location.latitude,
      ],
      point = project(coordinate);
    const gx = Math.floor(point.x / radius),
      gy = Math.floor(point.y / radius);
    let known: number | undefined;
    for (let x = gx - 1; x <= gx + 1 && known === undefined; x++)
      for (let y = gy - 1; y <= gy + 1 && known === undefined; y++)
        for (const index of grid.get(`${x}:${y}`) ?? []) {
          const cluster = clusters[index];
          if (Math.hypot(cluster.x - point.x, cluster.y - point.y) <= radius) {
            known = index;
            break;
          }
        }
    if (known !== undefined) {
      const cluster = clusters[known].group;
      cluster.cards.push(card);
      cluster.coincident &&=
        cluster.coordinate[0] === coordinate[0] &&
        cluster.coordinate[1] === coordinate[1];
    } else {
      const index = clusters.length;
      clusters.push({
        group: { cards: [card], coordinate, coincident: true },
        x: point.x,
        y: point.y,
      });
      const bucket = grid.get(`${gx}:${gy}`) ?? [];
      bucket.push(index);
      grid.set(`${gx}:${gy}`, bucket);
    }
  }
  return clusters.map((cluster) => cluster.group);
}
/** Separate coincident marker buttons in pixels without changing geographic coordinates. */
export function fanOffset(index: number, total: number): [number, number] {
  if (total < 2) return [0, 0];
  const columns = Math.ceil(Math.sqrt(total));
  const rows = Math.ceil(total / columns);
  return [
    ((index % columns) - (columns - 1) / 2) * 44,
    (Math.floor(index / columns) - (rows - 1) / 2) * 44,
  ];
}
