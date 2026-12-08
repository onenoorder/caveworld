import { Vector3 } from "three";
import { Storage } from ".";

class BigStorageHouse extends Storage {
	constructor(position: Vector3) {
    // CAV-018: the legacy 48 (storageLimit) is removed — item capacity is
    // 48 slots × 64 via BUILDING_SLOT_COUNTS/InventoryService; 6 is maxWorkers.
    super('BigStorageHouse', position, 3, 4, 1, 6);
  }
}

export { BigStorageHouse };