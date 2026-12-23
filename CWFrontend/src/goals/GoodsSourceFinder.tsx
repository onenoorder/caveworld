import { Vector3 } from 'three';
import { EntityService, InventoryService } from '_services/index';
import { IBuilding, IStorage } from '_buildings/index';
import { ItemIds } from '_utilities/Enums';

// CAV-023 (architecture D5): storage-selection helper for the goods-prep
// transport legs. Scans EntityService.buildings for IStorage buildings that
// currently hold stock of the item (InventoryService.Count — the built-state
// gate makes unbuilt storages stockless by construction) and returns the
// nearest by position — the JobService.Find distance precedent.
//
// Selection happens at goal activation (or per wait-poll tick), never cached:
// a placement-time snapshot would be stale the moment any stock moves
// (architecture D3's dynamic-evaluation decision). No stock anywhere → null
// (the caller enters its wait state, AC-7).
//
// Import discipline (architecture D10): the service reference is used only
// inside the function body — the tolerated services→jobs→tasks→goals→services
// cycle shape never resolves at module init.

export function FindNearestStorageWithStock(item: ItemIds, from: Vector3): IStorage | null {
  const buildings: IBuilding[] = EntityService.Instance.buildings;

  let nearest: IStorage | null = null;
  let nearestDistance = Infinity;

  for (const building of buildings) {
    const storage = building as IStorage;
    if (!IsStorage(storage)) {
      continue;
    }

    if (InventoryService.Instance.Count(storage, item) <= 0) {
      continue;
    }

    const distance = storage.position.distanceTo(from);
    if (distance < nearestDistance) {
      nearestDistance = distance;
      nearest = storage;
    }
  }

  return nearest;
}

// The storages family is duck-typed by its worker fields (workers/maxWorkers)
// — IStorage adds those to IBuilding, and every concrete storage exposes them.
// An IBuilding-typed entry without them is a house/factory/mine and never a
// stock source (the same IsPlant-style duck typing EntityService uses).
function IsStorage(building: IBuilding): boolean {
  return 'maxWorkers' in building && 'workers' in building;
}
