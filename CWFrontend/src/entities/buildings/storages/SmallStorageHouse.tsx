import { Vector3 } from "three";
import { Storage } from ".";

class SmallStorageHouse extends Storage {
	constructor(position: Vector3) {
    // CAV-018: the legacy 12 (storageLimit) is removed — item capacity is
    // 12 slots × 64 via BUILDING_SLOT_COUNTS/InventoryService; 2 is maxWorkers.
    super('SmallStorageHouse', position, 2, 2, 1, 2);
  }
}

export { SmallStorageHouse };