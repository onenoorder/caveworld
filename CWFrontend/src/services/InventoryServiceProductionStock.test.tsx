import { Vector3 } from 'three';
import { InventoryService, EntityService } from '_services/index';
import { ItemIds } from '_utilities/Enums';
import { SlotStatus, SmallStorageHouse } from '_buildings/index';
import { Woodworks } from '_buildings/factories/index';

// CAV-027 test design suite PSJ (TC-P1..P3): the panel projection over the
// re-laid Woodworks — GetBuildingStock returns the 4 kind-gated SlotViews the
// existing BuildingInventoryView renders (rows 0-1 Log input, 2-3 Planks
// output), and hauled planks read through the unchanged storage surface.

function makeBuiltWoodworks(): Woodworks {
  const woodworks = new Woodworks(new Vector3(0, 0, 0));
  woodworks.state = 4;
  return woodworks;
}

describe('Woodworks panel projection (CAV-027 PSJ)', () => {
  beforeEach(() => {
    InventoryService.Setup();
    EntityService.Setup({ add: jest.fn(), remove: jest.fn(), clear: jest.fn() } as any);
  });

  it('PSJ-01: an empty built Woodworks projects 4 honest-zero SlotViews (AC-5, TC-P2)', () => {
    // Arrange
    const woodworks = makeBuiltWoodworks();

    // Act
    const stock = InventoryService.Instance.GetBuildingStock(woodworks);

    // Assert — rows 0-3 all empty; the panel renders the em-dash placeholder
    // itself (itemType null), never an invented kind.
    expect(stock).toHaveLength(4);
    for (const view of stock) {
      expect(view).toEqual({ itemType: null, count: 0, status: SlotStatus.Empty });
    }
  });

  it('PSJ-02: stocked slots project rows 0-1 Log and 2-3 Planks with live statuses (AC-5, TC-P1)', () => {
    // Arrange — 2 logs in the input, 4 planks in the output (one processed log).
    const woodworks = makeBuiltWoodworks();
    InventoryService.Instance.Add(woodworks, ItemIds.Log, 2);
    InventoryService.Instance.Add(woodworks, ItemIds.Planks, 4);

    // Act
    const stock = InventoryService.Instance.GetBuildingStock(woodworks);

    // Assert — kind per row group, count/status derive as today.
    expect(stock[0]).toEqual({ itemType: ItemIds.Log, count: 2, status: SlotStatus.Partial });
    expect(stock[1]).toEqual({ itemType: null, count: 0, status: SlotStatus.Empty });
    expect(stock[2]).toEqual({ itemType: ItemIds.Planks, count: 4, status: SlotStatus.Partial });
    expect(stock[3]).toEqual({ itemType: null, count: 0, status: SlotStatus.Empty });
  });

  it('PSJ-03: a full output slot projects Full — the haul trigger is visible (AC-5)', () => {
    // Arrange — saturate the output group (2 x 64).
    const woodworks = makeBuiltWoodworks();
    InventoryService.Instance.Add(woodworks, ItemIds.Planks, 128);

    // Act + Assert
    const stock = InventoryService.Instance.GetBuildingStock(woodworks);
    expect(stock[2]).toEqual({ itemType: ItemIds.Planks, count: 64, status: SlotStatus.Full });
    expect(stock[3]).toEqual({ itemType: ItemIds.Planks, count: 64, status: SlotStatus.Full });
  });

  it('PSJ-04: hauled planks are visible in the storage panel through the unchanged read API (TC-P3)', () => {
    // Arrange — a built storage that received a haul trip's planks.
    const storage = new SmallStorageHouse(new Vector3(8, 8, 0));
    storage.state = 4;
    InventoryService.Instance.Add(storage, ItemIds.Planks, 6);

    // Act
    const stock = InventoryService.Instance.GetBuildingStock(storage);

    // Assert — the Planks row sits beside any other stock, no new surface.
    expect(stock[0]).toEqual({ itemType: ItemIds.Planks, count: 6, status: SlotStatus.Partial });
  });
});
