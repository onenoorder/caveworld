import { clickCell, seedStorage } from '../support/e2e';

// CAV-027 E2E — the first working production loop (test design TC-E2E1, P0):
//   place a Woodworks → a dwarf completes it → exactly one worker acquires the
//   production job → logs are fetched (storage-mediated) and processed → the
//   selection panel shows the 2 input + 2 output slot rows (Log / Planks,
//   N/64) → hauled Planks appear in the storage panel.
//
// Determinism pattern (goods-prep precedent): clear the boot dwarf and park
// the spawner; place on the proven buildable strip; seed logs into a storage
// on the proven strip cells. ItemIds literals (the enum is not on the __cw
// hook): Log = 10, Planks = 0.
const DWARF_CELL = { x: 132, y: 64 };
const PLACEMENT_CELL = { x: 121, y: 64 };
const STORAGE_CELL = { x: 126, y: 64 };
const LOG = 10;
const PLANKS = 0;

function clearDwarfs(win: any) {
  const service = win.__cw.services.EntityService.Instance;
  service.dwarfs.forEach((d: any) => win.__cw.world.scene.remove(d.object));
  service.dwarfs = [];
  win.__cw.world.spawnService.status = -1000000;
}

function prep(): void {
  cy.visit('/');
  cy.window().then((win: any) => clearDwarfs(win));
}

// Grid facts for the 3x5 Woodworks at the placement cell — granular
// CanPlace inputs so a divergence pinpoints itself (selection-panel precedent).
function expectWoodworksPlaceable(): void {
  cy.window().should((win: any) => {
    const map = win.__cw.services.MapService.Instance;
    const px = PLACEMENT_CELL.x;
    const py = PLACEMENT_CELL.y;
    for (let x = px; x < px + 5; x++) {
      expect(map.buildable[x][py], `buildable[${x}][${py}]`).to.eq(true);
    }
    for (let x = px; x < px + 5; x++) {
      expect(map.workable[x][py - 1], `workable[${x}][${py - 1}] must be false`).to.eq(false);
    }
    expect(map.CanPlace({ x: px, y: py, z: 0 }, 3, 5), 'CanPlace the Woodworks').to.eq(true);
  });
}

describe('CAV-027 Woodworks production (TC-E2E1)', () => {
  // The P0 happy loop: placement → construction → one worker → the panel.
  it('E2E-01: a placed Woodworks completes, is worked by one dwarf, and shows its 4 slot rows', () => {
    prep();

    // Arrange — logs seeded in a storage; one free dwarf nearby.
    seedStorage(STORAGE_CELL.x, STORAGE_CELL.y, LOG, 40);
    cy.window().then((win: any) => {
      win.__cw.helpers.addDwarf(DWARF_CELL.x, DWARF_CELL.y);
    });

    // Act — arm the Woodworks tool and place it on the proven cell.
    cy.get('img[alt="Woodworks"]').click();
    expectWoodworksPlaceable();
    clickCell(PLACEMENT_CELL.x, PLACEMENT_CELL.y);
    cy.get('img[alt="Woodworks"]').click(); // disarm

    // The site is registered, unbuilt, gated: buildProgress 0, no production
    // job effects while unbuilt (TC-E2E2's core folded in — nothing accepts
    // or processes before state 4).
    cy.window().should((win: any) => {
      const placed = win.__cw.services.EntityService.Instance.GetEntityAtPosition({ x: PLACEMENT_CELL.x, y: PLACEMENT_CELL.y, z: 0 });
      expect(placed, 'Woodworks placed').to.not.be.null;
      expect(placed.name).to.eq('Woodworks');
      expect(placed.state).to.be.lessThan(4);
      expect(placed.buildProgress).to.eq(0);
      expect(placed.inventory.slotCount, 'the 4-slot layout exists from placement').to.eq(4);
    });

    // AC-1: construction completes (16 dwarf build steps over the real walk
    // physics — the goods-prep spec's 4-minute window family), then the
    // production job is registered and dispatched to exactly one dwarf.
    cy.window({ timeout: 300000 }).should((win: any) => {
      const placed = win.__cw.services.EntityService.Instance.GetEntityAtPosition({ x: PLACEMENT_CELL.x, y: PLACEMENT_CELL.y, z: 0 });
      expect(placed.state, 'Woodworks completed').to.eq(4);

      const jobs = win.__cw.services.JobService.Instance.jobs as any[];
      const productionJob = jobs.find((job: any) => job.constructor.name === 'ProductionJob');
      expect(productionJob, 'ProductionJob registered at state 4').to.not.be.undefined;
      expect(productionJob.dwarfsLimit).to.eq(1);
      expect(productionJob.dwarfs, 'exactly one worker').to.have.length(1);
    });

    // AC-4 + AC-2: the worker fetches storage-mediated logs and processes
    // them. One log takes 30 s of in-building time; the fetch/haul physics
    // dominate the window (goods-prep pacing precedent), so this poll waits
    // for the FIRST planks to land in the output slots.
    cy.window({ timeout: 300000 }).should((win: any) => {
      const placed = win.__cw.services.EntityService.Instance.GetEntityAtPosition({ x: PLACEMENT_CELL.x, y: PLACEMENT_CELL.y, z: 0 });
      const planks = win.__cw.services.InventoryService.Instance.Count(placed, PLANKS);
      expect(planks, 'first planks produced').to.be.greaterThan(0);
      expect(planks, 'planks land in multiples of 4').to.satisfy((n: number) => n % 4 === 0);
    });

    // AC-5: select the Woodworks — the panel shows the 4 slot rows with
    // honest counts (render-doc DOM hooks).
    clickCell(PLACEMENT_CELL.x, PLACEMENT_CELL.y);
    cy.window().should((win: any) => {
      const panel = win.document.querySelector('[data-testid="selection-panel"]');
      expect(panel, 'panel mounted').to.not.be.null;
      expect(panel.getAttribute('data-entity-view')).to.eq('building');

      const rows = panel.querySelectorAll('[data-slot-index]');
      expect(rows.length, 'one row per slot (2 input + 2 output)').to.eq(4);

      // The status row reports the completed building.
      expect(panel.querySelector('[data-building-state]').getAttribute('data-building-state')).to.eq('built');
    });
  });

  // TC-E2E3: the wait-release proof — with no logs anywhere, nothing is
  // produced; seeding logs releases the loop (the worker idles, never stuck).
  it('E2E-02: without logs nothing is produced; seeding storage releases the wait', () => {
    prep();

    cy.window().then((win: any) => {
      win.__cw.helpers.addDwarf(DWARF_CELL.x, DWARF_CELL.y);
    });

    // Act — place a Woodworks with empty storages everywhere.
    cy.get('img[alt="Woodworks"]').click();
    clickCell(PLACEMENT_CELL.x, PLACEMENT_CELL.y);
    cy.get('img[alt="Woodworks"]').click();

    // Bounded window: construction completes; no planks are ever produced
    // while no building holds logs.
    cy.window({ timeout: 300000 }).should((win: any) => {
      const placed = win.__cw.services.EntityService.Instance.GetEntityAtPosition({ x: PLACEMENT_CELL.x, y: PLACEMENT_CELL.y, z: 0 });
      expect(placed.state, 'Woodworks completed').to.eq(4);
      const planks = win.__cw.services.InventoryService.Instance.Count(placed, PLANKS);
      expect(planks, 'no planks without logs').to.eq(0);
    });

    cy.wait(3000);
    cy.window().should((win: any) => {
      const placed = win.__cw.services.EntityService.Instance.GetEntityAtPosition({ x: PLACEMENT_CELL.x, y: PLACEMENT_CELL.y, z: 0 });
      expect(win.__cw.services.InventoryService.Instance.Count(placed, PLANKS), 'still zero across the sampling window').to.eq(0);
    });

    // Wait-release: seed the logs; the fetch leg finds them and the first
    // planks land in the output slots.
    seedStorage(STORAGE_CELL.x, STORAGE_CELL.y, LOG, 40);

    cy.window({ timeout: 300000 }).should((win: any) => {
      const placed = win.__cw.services.EntityService.Instance.GetEntityAtPosition({ x: PLACEMENT_CELL.x, y: PLACEMENT_CELL.y, z: 0 });
      const planks = win.__cw.services.InventoryService.Instance.Count(placed, PLANKS);
      expect(planks, 'production starts after logs land').to.be.greaterThan(0);
    });
  });

  // TC-P3 (e2e surface): hauled planks are visible when the storage house is
  // selected (AC-5's second half).
  it('E2E-03: hauled planks appear in the storage house panel', () => {
    prep();

    seedStorage(STORAGE_CELL.x, STORAGE_CELL.y, LOG, 40);
    cy.window().then((win: any) => {
      win.__cw.helpers.addDwarf(DWARF_CELL.x, DWARF_CELL.y);
    });

    cy.get('img[alt="Woodworks"]').click();
    clickCell(PLACEMENT_CELL.x, PLACEMENT_CELL.y);
    cy.get('img[alt="Woodworks"]').click();

    // Wait for real production AND a haul trip: planks must reach the storage
    // (the full loop — fetch, process, haul). Long window: multiple
    // fetch/process/haul cycles of real physics.
    cy.window({ timeout: 600000 }).should((win: any) => {
      const storages = win.__cw.services.EntityService.Instance.buildings.filter(
        (b: any) => b.name === 'SmallStorageHouse'
      );
      const totalPlanks = storages.reduce((sum: number, s: any) => sum + win.__cw.services.InventoryService.Instance.Count(s, PLANKS), 0);
      expect(totalPlanks, 'hauled planks reached the storage').to.be.greaterThan(0);
    });

    // Select the storage — the Planks row renders in the panel.
    clickCell(STORAGE_CELL.x, STORAGE_CELL.y);
    cy.window().should((win: any) => {
      const panel = win.document.querySelector('[data-testid="selection-panel"]');
      expect(panel, 'storage panel mounted').to.not.be.null;
      const rows = Array.from(panel.querySelectorAll('[data-slot-index]')) as HTMLElement[];
      const planksRow = rows.find(row => row.textContent.indexOf('Planks') >= 0);
      expect(planksRow, 'a Planks row is visible in the storage panel').to.exist;
    });
  });
});
