// Jest configuration for the Caveworld unit-test gate (Quality & Test Strategy
// bd53db55, "Coverage gate"). The strategy's end-state is 100% lines + 100%
// methods on ALL TypeScript under CWFrontend/src; the codebase has not been
// brought up to that bar yet (the strategy itself stages this: IdleJob must be
// wired/removed "before the coverage gate is tightened"). This config enforces
// the strategy gate on the files the gate currently covers — every file
// touched by a story must reach the bar — via a global threshold that applies
// to everything collected:
//
//   - lines: 100 + statements: 100  → the strategy's "100% lines"
//   - functions: 100                → the strategy's "100% methods" (Jest's
//                                     Istanbul names the metric "functions";
//                                     class methods and arrow-function fields
//                                     both count as functions)
//
// collectCoverageFrom therefore collects ONLY the files the gate protects
// (everything else would dilute the ratchet and defeat the hard-fail). Files
// leave the "ungated" pool only by being changed + tested to the bar; the
// pool itself never contains allow-listed Three.js/WebGL wrappers.
//
// The gate is hard: a miss fails the test run ("coverage threshold not met").
// Branches are reported but not gated, per the strategy's Assumptions.
module.exports = {
  testMatch: ['**/__tests__/**/*.{js,jsx,ts,tsx}', '**/*.{spec,test}.{js,jsx,ts,tsx}'],
  collectCoverageFrom: [
    // Gated files (CAV-002): 100% lines + methods required, hard fail.
    'src/World.tsx',
    'src/services/EntityService.tsx',
    'src/controls/Mouse.tsx',
    // Gated files (CAV-003, tier 1 — pure data structures, no WebGL):
    // the ratchet widens from 3 files toward all of src/, starting with the
    // utilities named by the story's task decomposition.
    'src/utilities/Stack/Stack.tsx',
    'src/utilities/Queue/Queue.tsx',
    'src/utilities/Graph/Graph.tsx',
    'src/utilities/Graph/GraphNode.tsx',
    // Gated files (CAV-022, inventory story): the domain module, the attach
    // point, the service, the pure-type contract, and the barrels this story
    // creates or touches (test design §6). Zero-countable-statement files
    // (barrels, the ItemIds enum, IBuilding.tsx, IInventory.tsx) carry empty
    // Istanbul counters: they join the pool, appear as 0% rows, and contribute
    // 0/0 counters — they cannot fail the global thresholds. Their gate is
    // compile-time (tsc strict) + the re-export/enum-member tests.
    'src/utilities/Enums/ItemIds.tsx',
    'src/entities/buildings/inventory/IInventory.tsx',
    'src/entities/buildings/inventory/Inventory.tsx',
    'src/entities/buildings/inventory/BuildingInventoryConfig.tsx',
    'src/entities/buildings/Building.tsx',
    'src/entities/buildings/IBuilding.tsx',
    'src/entities/buildings/index.ts',
        'src/services/InventoryService.tsx',
    'src/services/index.ts',
    // Gated files (CAV-024, starting goods): the pure config module joins the
    // pool (the story's single pool addition — test design §6). Apply logic
    // lives in the already-gated InventoryService; the WorldRuntime hook line
    // stays allow-listed.
    'src/entities/buildings/inventory/StartingGoods.tsx',
    // Gated files (CAV-019, dwarf carrying): the pure rules module, the
    // interface, the base entity (constructor init + Tick badge decision
    // logic), and the dwarfs barrel (0/0 counters — the re-export test + tsc
    // gate it; same family rule as the buildings barrel, test design §6).
    'src/entities/dwarfs/CarriedGoods.tsx',
    'src/entities/dwarfs/IDwarf.tsx',
    'src/entities/dwarfs/Dwarf.tsx',
    'src/entities/dwarfs/index.ts',
    // Gated files (CAV-018, storage houses): the 5 storages files this story
    // touches (storageLimit removal ripple) join the pool (ratchet rule —
    // test design §6). Storage.tsx carries real code (worker methods,
    // GetLimit, CreateMaterial via the texture boundary double); IStorage.tsx
    // is a zero-counter interface (compile-time gate); the three subclass
    // files are ctor-only. storages/index.ts is untouched and stays out.
        'src/entities/buildings/storages/Storage.tsx',
    'src/entities/buildings/storages/IStorage.tsx',
    'src/entities/buildings/storages/SmallStorageHouse.tsx',
    'src/entities/buildings/storages/MediumStorageHouse.tsx',
    'src/entities/buildings/storages/BigStorageHouse.tsx',
    // Gated files (CAV-021, selection panel): the interaction service, the two
    // controls this story touches for click/Escape routing, and the React
    // chrome (service + bridge hook + panel views/components). PlacementService
    // and KeyBoard are logic-bearing and jsdom-safe; GameComponent joins
    // because this story modifies it (the booted flag + panel mount). The
    // barrel-free components folder adds its five modules directly.
    'src/services/InteractionService.tsx',
    'src/services/PlacementService.tsx',
    'src/controls/KeyBoard.tsx',
    'src/GameComponent.tsx',
        'src/components/Panel/SelectionPanel.tsx',
    'src/components/Panel/BuildingInventoryView.tsx',
    'src/components/Panel/DwarfCarriedView.tsx',
    'src/components/Panel/useSelection.tsx',
    'src/components/Panel/panelViews.tsx',
    // Gated files (CAV-023, goods preparation): the jobs/, tasks/ and goals/
    // folders enter the pool for the FIRST time (test design §6 ratchet delta)
    // — every file this story created or touched, plus the barrels it
    // extended (0/0 counters, compile-time + re-export gated like the
    // buildings/dwarfs barrels above).
    'src/entities/buildings/inventory/ConstructionGoodsConfig.tsx',
    'src/jobs/index.ts',
    'src/jobs/Job.tsx',
    'src/jobs/BuildingConstructionJob.tsx',
    'src/jobs/GoodsPrepJob.tsx',
    'src/tasks/index.ts',
    'src/tasks/Task.tsx',
    'src/tasks/GoodsDeliveryTask.tsx',
    'src/goals/index.ts',
    'src/goals/Goal.tsx',
    'src/goals/CompositeGoal.tsx',
    'src/goals/DeliverGoodsGoal.tsx',
    'src/goals/CollectGoodsGoal.tsx',
    'src/goals/WithdrawGoodsGoal.tsx',
    'src/goals/DepositStagedGoal.tsx',
    'src/goals/GoodsSourceFinder.tsx',
        'src/goals/CraftStairGoal.tsx',
    'src/goals/DeconstructScaffoldingGoal.tsx',
    // Gated files (CAV-017, building construction prerequisites): the pure
    // evaluator (new prerequisites/ folder) and the extracted menu strip +
    // its bridge hook (components/Menu/ enters the pool for the first time —
    // test design §6 ratchet delta). InventoryService, PlacementService and
    // GameComponent are already gated above; their suites extend.
    'src/entities/buildings/prerequisites/EvaluatePrerequisites.tsx',
    'src/components/Menu/usePrerequisiteGate.tsx',
    'src/components/Menu/BuildingMenu.tsx',
    // Gated files (CAV-026, sleep cycle): the two goal modules this story
    // creates/touches (SleepGoal is pure logic — NOT allow-list eligible),
    // the spawn policy + factory pass-through it modifies, and the goals
    // barrel it extends (0/0 counters — tsc + the re-export/export-surface
    // tests gate it; same family rule as the dwarfs/buildings barrels).
        'src/goals/SleepGoal.tsx',
    'src/goals/LifeGoal.tsx',
    'src/services/SpawnService.tsx',
    'src/factories/DwarfFactory.tsx',
    'src/goals/index.ts',
    // Gated files (CAV-027, Woodworks production): the pure-data recipe module
    // and the kind-gated Inventory (extended, existing suite + new gating
    // suite), the new job/task/goal/leaf files with their suites, the recipe-
    // re-laid Woodworks (Tick state machine suite), and the barrels this story
    // extends (0/0 counters — compile-time + re-export gated, the established
    // family rule). Tree.tsx's one-line yield flip stays OUT of the pool: it
    // is covered behaviorally by the existing TreeHarvestJob suite (Log ×3
    // assertions, TC-T1/T2) and adding the Three.js-flavored entity wholesale
    // would pull untestable render plumbing into the gate — the same
    // ctor-only-subclass rationale the CAV-018 entry documents.
    'src/entities/buildings/inventory/ProductionRecipes.tsx',
    'src/jobs/ProductionJob.tsx',
    'src/tasks/OperateProductionTask.tsx',
    'src/goals/OperateProductionGoal.tsx',
    'src/goals/DepositGoodsGoal.tsx',
    'src/entities/buildings/factories/Woodworks.tsx',
    // Gated files (CAV-028, Stoneworks production): the re-laid concrete
    // factory (Tick state machine suite) and the digger seam (DigGoal enters
    // the pool for the FIRST time — the accrual/delivery logic is pure
    // composite-goal behavior over mocked service boundaries, not a
    // Three.js wrapper). The data modules (ProductionRecipes,
    // BuildingInventoryConfig, ItemIds) are already gated above; their suites
    // extend.
        'src/entities/buildings/factories/Stoneworks.tsx',
    'src/goals/DigGoal.tsx',
    // Gated files (CAV-038, bamboo/tree harvest stand-cell hotfix): the two
    // plant entity classes and the two harvest goals this story touches join
    // the pool with their new suites (test design ratchet delta). All four
    // are logic-bearing composites over service boundaries — the DigGoal
    // precedent — not Three.js wrappers; the harvest flow is behaviorally
    // covered (stand-cell selection, reservation filter, empty-path skip
    // guard) with MapService-shaped boundary doubles.
        'src/entities/buildings/BambooField.tsx',
    'src/entities/buildings/TreeForest.tsx',
    'src/goals/BambooHarvestGoal.tsx',
    'src/goals/TreeHarvestGoal.tsx',
    // CAV-038: IGraph declares the HasPosition probe the stand-cell selection
    // consumes (a pure interface extension — 0/0 counters, compile-time
    // gated per the established family rule).
    'src/utilities/Graph/IGraph.tsx',
    // Gated files (CAV-030, mine production): the shared Mine base joins the
    // pool with its new drip-Tick suite (test design hazard R8 - the 100%
    // gate silently does not apply unless the changed file is pooled). The
    // name-only subclasses (CoalMine/IronMine and the inert trio) stay out
    // per the ctor-only-subclass family rule; their behavior is covered
    // through the Mine suite, Building.test, and the factory switch suite.
    'src/entities/buildings/mines/Mine.tsx',
    // Gated files (CAV-034, On/Off operational gate): the Factory base joins
    // the pool (touched for the isFactory family marker — the CAV-030
    // Mine.tsx precedent: the 100% gate silently does not apply unless the
    // changed file is pooled; the ctor-only-subclass family rule does NOT
    // apply here because the marker makes the base logic-bearing for the
    // panel projection). IJob.tsx is a zero-counter interface (compile-time
    // + re-export gated, the barrel-family rule). ProductionJob/Job/LifeGoal/
    // OperateProductionGoal/Building/IBuilding and the five Panel modules
    // are already gated above; their suites extend.
    'src/entities/buildings/factories/Factory.tsx',
    'src/jobs/IJob.tsx',
    // Test-strategy allow-list: excluded from the gate entirely.
    '!src/services/TextureService.tsx',
    '!src/entities/Cave.tsx',
    '!src/entities/Map.tsx',
    // Same-family Three.js/WebGL bootstrap shell + scene-only scaffold
    // orchestration added by CAV-002 (per strategy: new Three.js wrappers
    // join the allow-list in the same PR).
    '!src/WorldRuntime.tsx',
    '!src/services/ScaffoldService.tsx',
    // CAV-019 (architecture D8/D9): in-scene badge mesh/canvas assembly — a
    // Three.js/CanvasTexture wrapper, logic-free by construction; the badge
    // decision logic (visibility, dirty-check) lives in the coverage-gated
    //     Dwarf.Tick. Same allow-list family rule as TextureService.
    '!src/entities/dwarfs/CarriedBadge.tsx',
    // CAV-021 (architecture D7): selection reticle — a Three.js LineSegments/
    // EdgesGeometry wrapper, mechanics-only by construction; the attach/
    // detach/only-one policy lives in the coverage-gated InteractionService
    // (the INT suite mocks this module at its boundary). Same family rule.
    '!src/entities/SelectionReticle.tsx',
    '!src/**/*.d.ts',
  ],
  coverageThreshold: {
    global: {
      lines: 100,
      statements: 100,
      functions: 100,
    },
  },
  moduleNameMapper: {
    '^_controls/(.*)$': '<rootDir>/src/controls/$1',
    '^_utilities/(.*)$': '<rootDir>/src/utilities/$1',
    '^_services/(.*)$': '<rootDir>/src/services/$1',
    '^_entities/(.*)$': '<rootDir>/src/entities/$1',
    '^_buildings/(.*)$': '<rootDir>/src/entities/buildings/$1',
    '^_houses/(.*)$': '<rootDir>/src/entities/buildings/houses/$1',
    '^_storages/(.*)$': '<rootDir>/src/entities/buildings/storages/$1',
    '^_dwarfs/(.*)$': '<rootDir>/src/entities/dwarfs/$1',
    '^_constructions/(.*)$': '<rootDir>/src/entities/constructions/$1',
    '^_jobs/(.*)$': '<rootDir>/src/jobs/$1',
    '^_tasks/(.*)$': '<rootDir>/src/tasks/$1',
    '^_factories/(.*)$': '<rootDir>/src/factories/$1',
    '^_behaviors/(.*)$': '<rootDir>/src/behaviors/$1',
    '^_goals/(.*)$': '<rootDir>/src/goals/$1',
  },
};
