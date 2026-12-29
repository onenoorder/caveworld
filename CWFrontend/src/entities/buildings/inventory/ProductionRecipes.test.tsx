import { ItemIds } from '_utilities/Enums';
import {
  ProductionRecipe, GetProductionRecipe, GetSlotAllowedKinds,
  SECONDS_PER_LOG, PLANKS_PER_LOG, PRODUCTION_WORKER_LIMIT, PRODUCTION_WAIT_REPOLL_SECONDS,
  SECONDS_PER_STONE, BRICKS_PER_STONE,
} from './ProductionRecipes';

// CAV-027 test design suite PRD: the pure-data production recipe — the
// story's fixed numbers live only here (AC-1/AC-2/AC-3/AC-8), the fail-safe
// getter mirrors GetSlotCount/GetStartingGoods, and the slot-kind projection
// is exhaustive over input-then-output rows. CAV-028 extends the data with
// the Stoneworks entry (TC-R1/TC-R2/TC-R4): Stone -> 1 Brick over 45 s,
// 2 input + 2 output slots — the second production building, one more data
// entry with zero shared-code change.
describe('ProductionRecipes (CAV-027 PRD)', () => {
  it('PRD-01: exports the story constants as plain data (AC-1..AC-3)', () => {
    // Arrange + Act + Assert — the tunable numbers, pinned.
    expect(PRODUCTION_WORKER_LIMIT).toBe(1);
    expect(SECONDS_PER_LOG).toBe(30);
    expect(PLANKS_PER_LOG).toBe(4);
    expect(PRODUCTION_WAIT_REPOLL_SECONDS).toBe(2);
    expect(Number.isInteger(PRODUCTION_WAIT_REPOLL_SECONDS)).toBe(true);
    // CAV-028: the Stoneworks numbers (Q2 resolved — the user's own values).
    expect(SECONDS_PER_STONE).toBe(45);
    expect(BRICKS_PER_STONE).toBe(1);
  });

  it('PRD-02: the Woodworks recipe is Log → 4 Planks over 30 s with 2+2 slots (AC-7, AC-8)', () => {
    // Arrange + Act
    const recipe = GetProductionRecipe('Woodworks');

    // Assert
    expect(recipe).not.toBeNull();
    const woodworks = recipe as ProductionRecipe;
    expect(woodworks.inputItem).toBe(ItemIds.Log);
    expect(woodworks.outputItem).toBe(ItemIds.Planks);
    expect(woodworks.outputPerInput).toBe(4);
    expect(woodworks.secondsPerInput).toBe(30);
    expect(woodworks.inputSlots).toBe(2);
    expect(woodworks.outputSlots).toBe(2);
  });

  it('TC-R1: the Stoneworks recipe is Stone → 1 Brick over 45 s with 2+2 slots (CAV-028)', () => {
    // Arrange + Act
    const recipe = GetProductionRecipe('Stoneworks');

    // Assert
    expect(recipe).not.toBeNull();
    const stoneworks = recipe as ProductionRecipe;
    expect(stoneworks.inputItem).toBe(ItemIds.Stone);
    expect(stoneworks.outputItem).toBe(ItemIds.Brick);
    expect(stoneworks.outputPerInput).toBe(BRICKS_PER_STONE);
    expect(stoneworks.secondsPerInput).toBe(SECONDS_PER_STONE);
    expect(stoneworks.inputSlots).toBe(2);
    expect(stoneworks.outputSlots).toBe(2);
  });

  it('PRD-03: non-production names resolve to null — fail-safe, mirroring GetSlotCount', () => {
    // Arrange + Act + Assert — the Stoneworks left the null list: it is a
    // production building as of CAV-028.
    expect(GetProductionRecipe('TinyHouse')).toBeNull();
    expect(GetProductionRecipe('MainHouse')).toBeNull();
    expect(GetProductionRecipe('SmallStorageHouse')).toBeNull();
    expect(GetProductionRecipe('Steelworks')).toBeNull();
    expect(GetProductionRecipe('Bamboo')).toBeNull();
    expect(GetProductionRecipe('Tree')).toBeNull();
    expect(GetProductionRecipe('NotABuilding')).toBeNull();
    expect(GetProductionRecipe('')).toBeNull();
    expect(GetProductionRecipe(undefined as any)).toBeNull();
  });

  it('PRD-04: slot kinds project input rows first, then output rows (AC-8)', () => {
    // Arrange + Act
    const kinds = GetSlotAllowedKinds('Woodworks');

    // Assert — rows 0–1 accept Log, rows 2–3 accept Planks.
    expect(kinds).toEqual([
      ItemIds.Log, ItemIds.Log,
      ItemIds.Planks, ItemIds.Planks,
    ]);
  });

  it('TC-R2: Stoneworks slot kinds project Stone rows 0–1, Brick rows 2–3 (CAV-028)', () => {
    // Arrange + Act
    const kinds = GetSlotAllowedKinds('Stoneworks');

    // Assert — the recipe-driven kind gate the AC-6 panel rows ride on.
    expect(kinds).toEqual([
      ItemIds.Stone, ItemIds.Stone,
      ItemIds.Brick, ItemIds.Brick,
    ]);
  });

  it('PRD-05: non-production names project undefined — the ungated any-kind inventory', () => {
    // Arrange + Act + Assert — every existing building keeps its behavior.
    expect(GetSlotAllowedKinds('TinyHouse')).toBeUndefined();
    expect(GetSlotAllowedKinds('SmallStorageHouse')).toBeUndefined();
    expect(GetSlotAllowedKinds('MainHouse')).toBeUndefined();
    expect(GetSlotAllowedKinds('Steelworks')).toBeUndefined();
    expect(GetSlotAllowedKinds('Bamboo')).toBeUndefined();
    expect(GetSlotAllowedKinds('NotABuilding')).toBeUndefined();
    expect(GetSlotAllowedKinds(undefined as any)).toBeUndefined();
  });
});
