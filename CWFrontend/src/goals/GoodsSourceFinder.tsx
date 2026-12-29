import { Vector3 } from 'three';
import { EntityService, InventoryService } from '_services/index';
import { IBuilding, IStorage } from '_buildings/index';
import { ItemIds } from '_utilities/Enums';

// CAV-023 (architecture D5): storage-selection helper for the goods-prep
// transport legs. Scans EntityService.buildings for IStorage buildings that
// currently hold stock of the item (InventoryService.Count — the built-state
// gate makes unbuilt storages stockless by construction) and returns the
// nearest by position — the JobService.Find distance precedent. MainHouse is
// checked only when no storage holds the requested item.
//
// Selection happens at goal activation (or per wait-poll tick), never cached:
// a placement-time snapshot would be stale the moment any stock moves
// (architecture D3's dynamic-evaluation decision). No stock anywhere → null
// (the caller enters its wait state, AC-7).
//
// Import discipline (architecture D10): the service reference is used only
// inside the function body — the tolerated services→jobs→tasks→goals→services
// cycle shape never resolves at module init.

export function FindNearestStorageWithStock(item: ItemIds, from: Vector3): IBuilding | null {
  const buildings: IBuilding[] = EntityService.Instance.buildings;

  let nearest: IBuilding | null = null;
  let nearestDistance = Infinity;

  for (const building of buildings) {
    if (!IsStorage(building)) {
      continue;
    }

    if (InventoryService.Instance.Count(building, item) <= 0) {
      continue;
    }

    const distance = building.position.distanceTo(from);
    if (distance < nearestDistance) {
      nearestDistance = distance;
      nearest = building;
    }
  }

  if (nearest) {
    return nearest;
  }

  const mainHouse = buildings.find(building =>
    building.name === 'MainHouse' && InventoryService.Instance.Count(building, item) > 0
  );
  return mainHouse || null;
}

export function FindNearestStorageWithCapacity(item: ItemIds, from: Vector3): IBuilding | null {
  let nearest: IBuilding | null = null;
  let nearestDistance = Infinity;

  for (const building of EntityService.Instance.buildings) {
    if (InventoryService.Instance.CanAccept(building, item, 1) <= 0) {
      continue;
    }

    if (!IsStorage(building) && building.name !== 'MainHouse') {
      continue;
    }

    const distance = building.position.distanceTo(from);
    if (distance < nearestDistance) {
      nearestDistance = distance;
      nearest = building;
    }
  }

  return nearest;
}

function IsStorage(building: IBuilding): building is IStorage {
  return 'maxWorkers' in building && 'workers' in building;
}
