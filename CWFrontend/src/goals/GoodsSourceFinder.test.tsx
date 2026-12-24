import { Vector3 } from 'three';
import { EntityService, InventoryService } from '_services/index';
import { ItemIds } from '_utilities/Enums';
import { SmallStorageHouse, BigStorageHouse } from '_buildings/index';
import { MainHouse } from '_houses/index';
import { FindNearestStorageWithStock } from './GoodsSourceFinder';

// CAV-023 test design suite GSF: nearest stocked storage is preferred; the
// stocked MainHouse is a fallback, while other non-storages are ignored.

// A Destroy stub: EntityService.Setup destroys the previous instance's
// registry, so anything left in buildings[] must carry the method.
function withDestroy(building: any): any {
  building.Destroy = jest.fn();
  return building;
}

describe('GoodsSourceFinder (CAV-023 GSF)', () => {
  beforeEach(() => {
    InventoryService.Setup();
    EntityService.Setup({ add: jest.fn(), remove: jest.fn(), clear: jest.fn() } as any);
  });

  it('GSF-01: returns the nearest storage that holds the item', () => {
    // Arrange — far storage with stock, near storage without.
    const far = new SmallStorageHouse(new Vector3(10, 10, 0));
    far.state = 4;
    InventoryService.Instance.Add(far, ItemIds.Bamboo, 5);
    const nearEmpty = new SmallStorageHouse(new Vector3(1, 1, 0));
    nearEmpty.state = 4;
    EntityService.Instance.buildings.push(far, nearEmpty);

    // Act
    const found = FindNearestStorageWithStock(ItemIds.Bamboo, new Vector3(0, 0, 0));

    // Assert — the stockless near storage never wins.
    expect(found).toBe(far);
  });

  it('GSF-02: prefers the nearer of two stocked storages', () => {
    // Arrange
    const far = new BigStorageHouse(new Vector3(20, 20, 0));
    far.state = 4;
    InventoryService.Instance.Add(far, ItemIds.Stone, 5);
    const near = new SmallStorageHouse(new Vector3(2, 2, 0));
    near.state = 4;
    InventoryService.Instance.Add(near, ItemIds.Stone, 5);
    EntityService.Instance.buildings.push(far, near);

    // Act
    const found = FindNearestStorageWithStock(ItemIds.Stone, new Vector3(0, 0, 0));

    // Assert
    expect(found).toBe(near);
  });

  it('GSF-03: ignores houses and factories (duck-typed storage check)', () => {
    // Arrange — the only registered building is a house (no worker fields).
    const house = withDestroy({ position: new Vector3(1, 1, 0), name: 'TinyHouse' });
    EntityService.Instance.buildings.push(house);

    // Act
    const found = FindNearestStorageWithStock(ItemIds.Bamboo, new Vector3(0, 0, 0));

    // Assert
    expect(found).toBeNull();
  });

  it('GSF-03b: includes the stocked MainHouse as a construction-goods source', () => {
    const mainHouse = new MainHouse(new Vector3(1, 1, 0));
    InventoryService.Instance.ApplyStartingGoods(mainHouse);
    EntityService.Instance.buildings.push(mainHouse);

    const found = FindNearestStorageWithStock(ItemIds.Bamboo, new Vector3(0, 0, 0));

    expect(found).toBe(mainHouse);
  });

  it('GSF-03c: prefers a stocked storage over the nearer MainHouse', () => {
    const storage = new SmallStorageHouse(new Vector3(20, 20, 0));
    storage.state = 4;
    InventoryService.Instance.Add(storage, ItemIds.Bamboo, 5);
    const mainHouse = new MainHouse(new Vector3(1, 1, 0));
    InventoryService.Instance.ApplyStartingGoods(mainHouse);
    EntityService.Instance.buildings.push(mainHouse, storage);

    const found = FindNearestStorageWithStock(ItemIds.Bamboo, new Vector3(0, 0, 0));

    expect(found).toBe(storage);
  });

  it('GSF-04: null when no storage holds the item (wait-state signal)', () => {
    // Arrange — a built but empty storage.
    const storage = new SmallStorageHouse(new Vector3(4, 4, 0));
    storage.state = 4;
    EntityService.Instance.buildings.push(storage);

    // Act
    const found = FindNearestStorageWithStock(ItemIds.Planks, new Vector3(0, 0, 0));

    // Assert
    expect(found).toBeNull();
  });

  it('GSF-05: unbuilt storages hold no stock (the Add gate keeps them empty)', () => {
    // Arrange — an unbuilt storage: state < 4 means Add rejects everything,
    // so Count is 0 and the finder must not hand it out.
    const unbuilt = new SmallStorageHouse(new Vector3(1, 1, 0));
    expect(unbuilt.state).toBe(0);
    EntityService.Instance.buildings.push(unbuilt);

    // Act
    const found = FindNearestStorageWithStock(ItemIds.Bamboo, new Vector3(0, 0, 0));

    // Assert
    expect(found).toBeNull();
  });

  it('GSF-06: one storage holds the item, a nearer one holds only other items', () => {
    // Arrange — the nearer storage carries Stone only; the farther one has
    // the Bamboo. The item filter must beat proximity (two iterations take
    // the improvement path).
    const nearWrongItem = new SmallStorageHouse(new Vector3(1, 1, 0));
    nearWrongItem.state = 4;
    InventoryService.Instance.Add(nearWrongItem, ItemIds.Stone, 5);
    const farRightItem = new SmallStorageHouse(new Vector3(30, 30, 0));
    farRightItem.state = 4;
    InventoryService.Instance.Add(farRightItem, ItemIds.Bamboo, 5);
    EntityService.Instance.buildings.push(nearWrongItem, farRightItem);

    // Act
    const found = FindNearestStorageWithStock(ItemIds.Bamboo, new Vector3(0, 0, 0));

    // Assert
    expect(found).toBe(farRightItem);
  });

  it('GSF-07: iterating stocked storages keeps the nearest (improvement branch)', () => {
    // Arrange — two stocked storages pushed nearest-first; the second
    // (farther) candidate must NOT replace the first.
    const near = new SmallStorageHouse(new Vector3(1, 1, 0));
    near.state = 4;
    InventoryService.Instance.Add(near, ItemIds.Planks, 5);
    const far = new SmallStorageHouse(new Vector3(40, 40, 0));
    far.state = 4;
    InventoryService.Instance.Add(far, ItemIds.Planks, 5);
    EntityService.Instance.buildings.push(near, far);

    // Act
    const found = FindNearestStorageWithStock(ItemIds.Planks, new Vector3(0, 0, 0));

    // Assert
    expect(found).toBe(near);
  });
});
