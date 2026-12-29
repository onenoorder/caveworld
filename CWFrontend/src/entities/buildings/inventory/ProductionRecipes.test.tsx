import { ItemIds } from '_utilities/Enums';
import {
  ProductionRecipe, GetProductionRecipe, GetSlotAllowedKinds,
  GetSecondsPerDrip, GetStartThreshold, GetRecipeInputs, GetInputSlotCount,
  SECONDS_PER_LOG, PLANKS_PER_LOG, PRODUCTION_WORKER_LIMIT, PRODUCTION_WAIT_REPOLL_SECONDS,
  SECONDS_PER_STONE, BRICKS_PER_STONE,
  SECONDS_PER_INPUT_MINE, OUTPUT_PER_INPUT_MINE, SECONDS_PER_OUTPUT_DRIP_MINE,
  MINE_START_THRESHOLD_LOGS,
  IRON_PER_STEEL, COAL_PER_STEEL, SECONDS_PER_STEELWORKS_CYCLE,
} from './ProductionRecipes';
import { GetSlotCount } from './BuildingInventoryConfig';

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

  it('PRD-08: the inert mines keep no recipe entry - recipe presence is the productivity gate (AC-8)', () => {
    // Arrange + Act + Assert - Goldmine/Crystalmine/Mithrilmine stay inert
    // by data; the fail-safe null contract is unchanged for everything else.
    expect(GetProductionRecipe('Goldmine')).toBeNull();
    expect(GetProductionRecipe('Crystalmine')).toBeNull();
    expect(GetProductionRecipe('Mithrilmine')).toBeNull();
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

// CAV-031 test design suite PRD-S (dual-input recipe + read seams): the
// game's first multi-input recipe entry, its product-fixed constants, the
// input-side read seams (the CAV-030 optional-field house pattern), and the
// slot projection the kind-gated inventory rides on (AC-2).
describe('Steelworks dual-input recipe (CAV-031 PRD-S)', () => {
  it('PRD-S1: exports the Steelworks constants as plain data (product-fixed, AC-3)', () => {
    // Arrange + Act + Assert - the 2026-12-29 user-fixed numbers, pinned.
    expect(IRON_PER_STEEL).toBe(3);
    expect(COAL_PER_STEEL).toBe(2);
    expect(SECONDS_PER_STEELWORKS_CYCLE).toBe(60);
  });

  it('PRD-S2: the Steelworks recipe consumes 3 Iron + 2 Coal per cycle into 1 Steel over 60 s (AC-2, AC-3)', () => {
    // Arrange + Act
    const recipe = GetProductionRecipe('Steelworks');

    // Assert - the full dual-input entry: the normalized entries carry the
    // per-kind quantities; the legacy mirror fields pin the slot layout.
    expect(recipe).not.toBeNull();
    const steelworks = recipe as ProductionRecipe;
    expect(steelworks.inputs).toBeDefined();
    expect(steelworks.inputs).toHaveLength(2);
    expect(steelworks.inputs![0]).toEqual({ item: ItemIds.Iron, qtyPerCycle: IRON_PER_STEEL });
    expect(steelworks.inputs![1]).toEqual({ item: ItemIds.Coal, qtyPerCycle: COAL_PER_STEEL });
    expect(steelworks.outputItem).toBe(ItemIds.Steel);
    expect(steelworks.outputPerInput).toBe(1);
    expect(steelworks.secondsPerInput).toBe(SECONDS_PER_STEELWORKS_CYCLE);
    expect(steelworks.inputSlots).toBe(2);
    expect(steelworks.outputSlots).toBe(1);
    // No drip/threshold fields - the Steelworks is a burst-cycle factory.
    expect(steelworks.secondsPerDrip).toBeUndefined();
    expect(steelworks.startThreshold).toBeUndefined();
  });

  it('PRD-S3: GetSlotAllowedKinds projects one kind-gated slot per input entry, then the output slot (AC-2)', () => {
    // Arrange + Act + Assert - recipe order: Iron row 0, Coal row 1,
    // Steel row 2.
    expect(GetSlotAllowedKinds('Steelworks')).toEqual([
      ItemIds.Iron, ItemIds.Coal, ItemIds.Steel,
    ]);
  });

  it('PRD-S4: GetSlotCount resolves 3 via the recipe-first consult (the legacy 8 row is superseded)', () => {
    // Arrange + Act + Assert - 2 input entries + 1 output = 3, through the
    // same GetSlotCount the Building constructor consults.
    expect(GetSlotCount('Steelworks')).toBe(3);
    expect(GetInputSlotCount(GetProductionRecipe('Steelworks') as ProductionRecipe)).toBe(2);
  });

  it('PRD-S5: GetRecipeInputs normalizes every landed single-input recipe to one entry at qtyPerCycle 1 (R5 parity)', () => {
    // Arrange - all four landed single-input recipes.
    const woodworks = GetProductionRecipe('Woodworks') as ProductionRecipe;
    const stoneworks = GetProductionRecipe('Stoneworks') as ProductionRecipe;
    const coalmine = GetProductionRecipe('Coalmine') as ProductionRecipe;
    const ironmine = GetProductionRecipe('Ironmine') as ProductionRecipe;

    // Act
    const woodworksInputs = GetRecipeInputs(woodworks);
    const stoneworksInputs = GetRecipeInputs(stoneworks);
    const coalmineInputs = GetRecipeInputs(coalmine);
    const ironmineInputs = GetRecipeInputs(ironmine);

    // Assert - the single-input recipes carry no inputs field, read their
    // legacy fields through the seam, and normalize to qtyPerCycle 1; their
    // input slot counts stay the legacy values (byte-identical semantics).
    expect(woodworks.inputs).toBeUndefined();
    expect(woodworksInputs).toEqual([{ item: ItemIds.Log, qtyPerCycle: 1 }]);
    expect(GetInputSlotCount(woodworks)).toBe(2);
    expect(stoneworks.inputs).toBeUndefined();
    expect(stoneworksInputs).toEqual([{ item: ItemIds.Stone, qtyPerCycle: 1 }]);
    expect(GetInputSlotCount(stoneworks)).toBe(2);
    expect(coalmine.inputs).toBeUndefined();
    expect(coalmineInputs).toEqual([{ item: ItemIds.Log, qtyPerCycle: 1 }]);
    expect(GetInputSlotCount(coalmine)).toBe(1);
    expect(ironmine.inputs).toBeUndefined();
    expect(ironmineInputs).toEqual([{ item: ItemIds.Log, qtyPerCycle: 1 }]);
    expect(GetInputSlotCount(ironmine)).toBe(1);
  });

  it('PRD-S6: GetRecipeInputs passes the multi-input entries verbatim (D1 normalization asymmetry)', () => {
    // Arrange
    const steelworks = GetProductionRecipe('Steelworks') as ProductionRecipe;

    // Act + Assert - the seam returns the same entries the entry declares
    // (same array contents, recipe order preserved).
    expect(GetRecipeInputs(steelworks)).toBe(steelworks.inputs);
    expect(GetInputSlotCount(steelworks)).toBe(2);
  });
});
