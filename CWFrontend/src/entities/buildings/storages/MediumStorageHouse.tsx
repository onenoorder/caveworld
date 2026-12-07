import { Vector3 } from "three";
import { Storage } from ".";

class MediumStorageHouse extends Storage {
	constructor(position: Vector3) {
    // CAV-018: the legacy 24 (storageLimit) is removed — item capacity is
    // 24 slots × 64 via BUILDING_SLOT_COUNTS/InventoryService; 4 is maxWorkers.
    super('MediumStorageHouse', position, 2, 4, 1, 4);
  }
}

export { MediumStorageHouse };