import { ItemIds } from '_utilities/Enums';
import {
  ProductionRecipe, GetProductionRecipe, GetSlotAllowedKinds,
  GetSecondsPerDrip, GetStartThreshold,
  SECONDS_PER_LOG, PLANKS_PER_LOG, PRODUCTION_WORKER_LIMIT, PRODUCTION_WAIT_REPOLL_SECONDS,
  SECONDS_PER_STONE, BRICKS_PER_STONE,
  SECONDS_PER_INPUT_MINE, OUTPUT_PER_INPUT_MINE, SECONDS_PER_OUTPUT_DRIP_MINE,
  MINE_START_THRESHOLD_LOGS,
  SECONDS_PER_INPUT_MINE_STEEL, OUTPUT_PER_INPUT_MINE_STEEL,
  SECONDS_PER_OUTPUT_DRIP_MINE_STEEL, MINE_START_THRESHOLD_STEEL,
} from './ProductionRecipes';

// CAV-027 test design suite PRD: the pure-data production recipe — the
// story's fixed numbers live only here (AC-1/AC-2/AC-3/AC-8), the fail-safe
// getter mirrors GetSlotCount/GetStartingGoods, and the slot-kind projection
// is exhaustive over input-then-output rows. CAV-028 extends the data with
// the Stoneworks entry (TC-R1/TC-R2/TC-R4): Stone -> 4 Bricks over 45 s,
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
    // CAV-028: the Stoneworks production values.
    expect(SECONDS_PER_STONE).toBe(45);
    expect(BRICKS_PER_STONE).toBe(4);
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

  it('TC-R1: the Stoneworks recipe is Stone → 4 Bricks over 45 s with 2+2 slots (CAV-028)', () => {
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

// CAV-030 test design suite PRD-M (mine recipes): the two data entries that
// flip the mines from inert to productive, the product-fixed constants, the
// drip/threshold read seams, and the 30/10 = 3 consistency invariant.
describe('Mine production recipes (CAV-030 PRD-M)', () => {
  it('PRD-06: exports the mine constants as plain data (product-fixed, AC-2)', () => {
    // Arrange + Act + Assert - the 2026-12-29 user-fixed numbers, pinned.
    expect(SECONDS_PER_INPUT_MINE).toBe(30);
    expect(OUTPUT_PER_INPUT_MINE).toBe(3);
    expect(SECONDS_PER_OUTPUT_DRIP_MINE).toBe(10);
    expect(MINE_START_THRESHOLD_LOGS).toBe(21);
  });

  it.each([
    ['Coalmine', ItemIds.Coal],
    ['Ironmine', ItemIds.Iron],
  ])('PRD-07: %s is Log -> 3 %s over 30 s via 10 s drips, 1+2 slots, threshold 21 (AC-4, AC-5)', (name, ore) => {
    // Arrange + Act
    const recipe = GetProductionRecipe(name);

    // Assert - the full product-fixed entry (AC-4: ironmine parity by data).
    expect(recipe).not.toBeNull();
    const mine = recipe as ProductionRecipe;
    expect(mine.inputItem).toBe(ItemIds.Log);
    expect(mine.outputItem).toBe(ore);
    expect(mine.outputPerInput).toBe(OUTPUT_PER_INPUT_MINE);
    expect(mine.secondsPerInput).toBe(SECONDS_PER_INPUT_MINE);
    expect(mine.inputSlots).toBe(1);
    expect(mine.outputSlots).toBe(2);
    expect(mine.secondsPerDrip).toBe(SECONDS_PER_OUTPUT_DRIP_MINE);
    expect(mine.startThreshold).toBe(MINE_START_THRESHOLD_LOGS);
  });

    it('PRD-08: Goldmine keeps no recipe entry - recipe presence is the productivity gate (AC-8)', () => {
    // Arrange + Act + Assert - CAV-039 moved Crystalmine/Mithrilmine into
    // the productive set (suite PRD-M-STEEL below); Goldmine alone stays
    // inert by data, and the fail-safe null contract is unchanged for
    // everything else.
    expect(GetProductionRecipe('Goldmine')).toBeNull();
  });

  it('PRD-09: slot kinds project 1 Log row + 2 ore rows for each mine (AC-5 kind-gating)', () => {
    // Arrange + Act + Assert - [Log, Coal, Coal] and [Log, Iron, Iron].
    expect(GetSlotAllowedKinds('Coalmine')).toEqual([ItemIds.Log, ItemIds.Coal, ItemIds.Coal]);
    expect(GetSlotAllowedKinds('Ironmine')).toEqual([ItemIds.Log, ItemIds.Iron, ItemIds.Iron]);
  });

  it('PRD-10: the drip intervals derive from one accumulator - 30 / 10 === 3 (R2 consistency invariant)', () => {
    // Arrange + Act + Assert - net rate consistency by construction: three
    // drips fire per input interval, so 3 ore per Log can never drift.
    expect(SECONDS_PER_INPUT_MINE / SECONDS_PER_OUTPUT_DRIP_MINE).toBe(OUTPUT_PER_INPUT_MINE);
  });

    it('PRD-11: the read seams default the optional fields - burst + threshold 1 (Woodworks regression guard)', () => {
    // Arrange - the landed Woodworks entry, untouched.
    const woodworks = GetProductionRecipe('Woodworks') as ProductionRecipe;
    const mine = GetProductionRecipe('Coalmine') as ProductionRecipe;

    // Act + Assert - absent fields read through the seams: the Woodworks
    // keeps its exact burst/threshold-1 behavior; the mine reads its data.
    expect(woodworks.secondsPerDrip).toBeUndefined();
    expect(woodworks.startThreshold).toBeUndefined();
    expect(GetSecondsPerDrip(woodworks)).toBe(30);
    expect(GetStartThreshold(woodworks)).toBe(1);
    expect(GetSecondsPerDrip(mine)).toBe(10);
    expect(GetStartThreshold(mine)).toBe(21);
  });
});

// CAV-039 test design suite PRD-M-STEEL (TC-05/TC-06/TC-09): the two steel
// mine entries, their construction-name keys (the casing trap), the slot-kind
// projection, and the sibling-no-regression pin.
describe('Mine steel recipes (CAV-039 PRD-M-STEEL)', () => {
  it('PRD-12: exports the steel-mine constants as plain data (Q2 resolved)', () => {
    // Arrange + Act + Assert - the CAV-039 numbers, pinned; the shared log
    // family constants above stay untouched (asserted again in PRD-06).
    expect(SECONDS_PER_INPUT_MINE_STEEL).toBe(30);
    expect(OUTPUT_PER_INPUT_MINE_STEEL).toBe(2);
    expect(SECONDS_PER_OUTPUT_DRIP_MINE_STEEL).toBe(15);
    expect(MINE_START_THRESHOLD_STEEL).toBe(6);
    expect(SECONDS_PER_INPUT_MINE).toBe(30);
    expect(OUTPUT_PER_INPUT_MINE).toBe(3);
    expect(SECONDS_PER_OUTPUT_DRIP_MINE).toBe(10);
    expect(MINE_START_THRESHOLD_LOGS).toBe(21);
  });

  it.each([
    ['Crystalmine', ItemIds.Crystal],
    ['Mithrilmine', ItemIds.Mithril],
  ])('PRD-13: %s is Steel -> 2 %s over 30 s via 15 s drips, 1+2 slots, threshold 6 (AC-1..AC-3)', (name, ore) => {
    // Arrange + Act
    const recipe = GetProductionRecipe(name);

    // Assert - the full resolved entry: construction-name key, Steel input,
    // the mine's ore, own cadence constants, mine slot layout.
    expect(recipe).not.toBeNull();
    const mine = recipe as ProductionRecipe;
    expect(mine.inputItem).toBe(ItemIds.Steel);
    expect(mine.outputItem).toBe(ore);
    expect(mine.outputPerInput).toBe(OUTPUT_PER_INPUT_MINE_STEEL);
    expect(mine.secondsPerInput).toBe(SECONDS_PER_INPUT_MINE_STEEL);
    expect(mine.inputSlots).toBe(1);
    expect(mine.outputSlots).toBe(2);
    expect(mine.secondsPerDrip).toBe(SECONDS_PER_OUTPUT_DRIP_MINE_STEEL);
    expect(mine.startThreshold).toBe(MINE_START_THRESHOLD_STEEL);
  });

  it('PRD-14: the recipe keys are the construction names - BuildingIds casing resolves null (the fail-safe trap)', () => {
    // Arrange + Act + Assert - R1: a wrong-casing key yields null and a
    // silently inert mine; the null contract is what the test documents.
    expect(GetProductionRecipe('CrystalMine')).toBeNull();
    expect(GetProductionRecipe('MithrilMine')).toBeNull();
    expect(GetProductionRecipe('crystalmine')).toBeNull();
    expect(GetProductionRecipe('mithrilmine')).toBeNull();
  });

  it('PRD-15: slot kinds project 1 Steel row + 2 ore rows for each steel mine (AC-3 kind-gating)', () => {
    // Arrange + Act + Assert - [Steel, Crystal, Crystal] and
    // [Steel, Mithril, Mithril]; the ore kinds differ per mine.
    expect(GetSlotAllowedKinds('Crystalmine')).toEqual([ItemIds.Steel, ItemIds.Crystal, ItemIds.Crystal]);
    expect(GetSlotAllowedKinds('Mithrilmine')).toEqual([ItemIds.Steel, ItemIds.Mithril, ItemIds.Mithril]);
  });

  it('PRD-16: the steel drip intervals derive from one accumulator - 30 / 15 === 2 (consistency invariant)', () => {
    // Arrange + Act + Assert - net rate consistency by construction: two
    // drips fire per input interval, so 2 ore per Steel can never drift.
    expect(SECONDS_PER_INPUT_MINE_STEEL / SECONDS_PER_OUTPUT_DRIP_MINE_STEEL).toBe(OUTPUT_PER_INPUT_MINE_STEEL);
  });

  it('PRD-17: the read seams read the steel entries - drip 15, threshold 6', () => {
    // Arrange - the two landed entries.
    const crystal = GetProductionRecipe('Crystalmine') as ProductionRecipe;
    const mithril = GetProductionRecipe('Mithrilmine') as ProductionRecipe;

    // Act + Assert - the optional fields are present in the data and read
    // through the same seams every consumer uses.
    expect(GetSecondsPerDrip(crystal)).toBe(15);
    expect(GetStartThreshold(crystal)).toBe(6);
    expect(GetSecondsPerDrip(mithril)).toBe(15);
    expect(GetStartThreshold(mithril)).toBe(6);
  });

  it('PRD-18: the sibling entries are unchanged - Coalmine/Ironmine data byte-identical in shape (TC-09, AC-5)', () => {
    // Arrange + Act
    const coal = GetProductionRecipe('Coalmine') as ProductionRecipe;
    const iron = GetProductionRecipe('Ironmine') as ProductionRecipe;

    // Assert - Log in, own ore out, the log-mine cadence (30/3/10/21),
    // mine slot layout; the steel mines must not have perturbed them.
    for (const mine of [coal, iron]) {
      expect(mine.inputItem).toBe(ItemIds.Log);
      expect(mine.outputPerInput).toBe(OUTPUT_PER_INPUT_MINE);
      expect(mine.secondsPerInput).toBe(SECONDS_PER_INPUT_MINE);
      expect(mine.secondsPerDrip).toBe(SECONDS_PER_OUTPUT_DRIP_MINE);
      expect(mine.startThreshold).toBe(MINE_START_THRESHOLD_LOGS);
      expect(mine.inputSlots).toBe(1);
      expect(mine.outputSlots).toBe(2);
    }
    expect(coal.outputItem).toBe(ItemIds.Coal);
    expect(iron.outputItem).toBe(ItemIds.Iron);
    expect(GetProductionRecipe('Goldmine')).toBeNull();
    expect(GetProductionRecipe('Woodworks')).not.toBeNull();
    expect(GetProductionRecipe('Stoneworks')).not.toBeNull();
  });
});
