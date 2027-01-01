import { Vector3 } from 'three';
import { EntityService, InventoryService, MapService } from '_services/index';
import { MainHouse, SmallStorageHouse } from '_buildings/index';
import { ItemIds } from '_utilities/Enums';
import { StoreCarriedGoodsGoal } from './StoreCarriedGoodsGoal';

function makeDwarf(x: number = 2, y: number = 1) {
  return {
    position: new Vector3(x, y, 0),
    carriedItem: ItemIds.Bamboo as ItemIds | null,
    carriedCount: 6,
  } as any;
}

describe('StoreCarriedGoodsGoal', () => {
  beforeEach(() => {
    InventoryService.Setup();
    (EntityService as any).Instance = { buildings: [] };
    (MapService as any).Instance = {
      paths: { ShortestUnweightedPath: jest.fn(() => []) },
    };
  });

  it('stores the load in the nearest storage house with free capacity', () => {
    // CAV-037: dwarf starts at (6,5) — the door cell of the storage at (5,5)
    const dwarf = makeDwarf(6, 5);
    const nearestFull = new SmallStorageHouse(new Vector3(1, 1, 0));
    nearestFull.state = 4;
    InventoryService.Instance.Add(nearestFull, ItemIds.Bamboo, 64 * nearestFull.inventory.slotCount);
    const nextNearest = new SmallStorageHouse(new Vector3(5, 5, 0));
    nextNearest.state = 4;
    // CAV-037: the haul walk parks at the door cell (door +1 ⇒ (6,5)); the
    // dwarf starts there so the mocked-path no-op walk still parks him on it.
    (nextNearest as any).GetDoorPosition = () => new Vector3(6, 5, 0);
    const farthest = new SmallStorageHouse(new Vector3(20, 20, 0));
    farthest.state = 4;
    (EntityService as any).Instance.buildings.push(nearestFull, nextNearest, farthest);

    const goal = new StoreCarriedGoodsGoal(dwarf);
    goal.Run(0.3);
    for (let index = 0; index < 5 && !goal.completed; index++)
      goal.Run(0.3);

    expect(goal.completed).toBe(true);
    expect(InventoryService.Instance.Count(nextNearest, ItemIds.Bamboo)).toBe(6);
    expect(InventoryService.Instance.Count(farthest, ItemIds.Bamboo)).toBe(0);
    expect(dwarf.carriedCount).toBe(0);
  });

  it('waits without dropping goods until a storage house becomes available', () => {
    const dwarf = makeDwarf();
    const goal = new StoreCarriedGoodsGoal(dwarf);

    goal.Run(0.3);
    expect(goal.completed).toBe(false);
    expect(dwarf.carriedCount).toBe(6);

    const storage = new SmallStorageHouse(new Vector3(1, 1, 0));
    storage.state = 4;
    (EntityService as any).Instance.buildings.push(storage);

    for (let index = 0; index < 6 && !goal.completed; index++)
      goal.Run(0.3);

    expect(goal.completed).toBe(true);
    expect(InventoryService.Instance.Count(storage, ItemIds.Bamboo)).toBe(6);
    expect(dwarf.carriedCount).toBe(0);
  });

  it('stores a full load in the MainHouse when no storage house has capacity', () => {
    const dwarf = makeDwarf();
    const mainHouse = new MainHouse(new Vector3(1, 1, 0));
    (EntityService as any).Instance.buildings.push(mainHouse);
    const goal = new StoreCarriedGoodsGoal(dwarf);

    for (let index = 0; index < 8 && !goal.completed; index++)
      goal.Run(0.3);

    expect(goal.completed).toBe(true);
    expect(InventoryService.Instance.Count(mainHouse, ItemIds.Bamboo)).toBe(6);
    expect(dwarf.carriedCount).toBe(0);
  });
});
