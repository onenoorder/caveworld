import { clickCell, seedStorage } from '../support/e2e';

// CAV-034 E2E — the On/Off operational toggle (test design TC-E1..E5, E7):
//   E1    select a built Woodworks → Working row present, default On (AC1).
//   E2/E3 toggle Off while the site is still under construction → the builder
//         finishes the BUILD (construction is not gated by this story), the
//         production job registers at completion, but no dwarf is ever
//         assigned and nothing is produced (AC2/AC3, the no-worker flavor —
//         the OFF assignment gate itself is unit-covered TC-U14–U16).
//   E4    toggle Off MID-SHIFT → the in-progress step completes, the worker
//         is released at that boundary (slot freed), production freezes with
//         stock held (AC3/AC5 — the make-or-break wedge proof).
//   E5    toggle back On → the job re-opens, the idle worker is re-assigned,
//         production resumes past the frozen stock (AC4).
//   E7    family space: an inert GoldMine shows and takes the toggle; a
//         storage house never shows the row (AC1/AC6).
//
// Determinism pattern (goods-prep/woodworks-production precedents): clear
// the boot dwarf and park the spawner; seed a dwarf when the test needs a
// worker; place on the proven buildable strip; seed logs into a storage on
// the proven strip cells. ItemIds literals (the enum is not on the __cw
// hook): Log = 10, Planks = 0.
//
// Boot plateau geometry (stoneworks-production precedent, probed against the
// live boot layout): the y=64 corridor runs x105..116 with the MainHouse at
// x117..120, so the 3x5 Woodworks sits at the corridor's left end at (107,64)
// — the (121,64) cell copied from the CAV-027 woodworks spec does NOT hold a
// 3x5 footprint on the current boot strips (x124..125 rows 65/66 are rock;
// replay-proven 2026-12-31), which cascaded every test into "no building"
// failures. The 2-wide storage goes to (114,64) (the stoneworks spec's
// proven storage cell) and the seeded dwarf to (123,64) (proven corridor
// cell right of the MainHouse).
const DWARF_CELL = { x: 123, y: 64 };
const PLACEMENT_CELL = { x: 107, y: 64 };
const STORAGE_CELL = { x: 114, y: 64 };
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

// Place a Woodworks on the proven cell (arm → click → disarm).
function placeWoodworks(): void {
  cy.get('img[alt="Woodworks"]').click();
  // Granular CanPlace inputs (woodworks/stoneworks precedent): a boot-layout
  // divergence pinpoints itself instead of cascading into "no building".
  cy.window().should((win: any) => {
    const map = win.__cw.services.MapService.Instance;
    const px = PLACEMENT_CELL.x;
    const py = PLACEMENT_CELL.y;
    for (let x = px; x < px + 5; x++) {
      expect(map.buildable[x][py], `buildable[${x}][${py}]`).to.eq(true);
      expect(map.buildable[x][py + 1], `buildable[${x}][${py + 1}]`).to.eq(true);
      expect(map.buildable[x][py + 2], `buildable[${x}][${py + 2}]`).to.eq(true);
    }
    expect(map.CanPlace({ x: px, y: py, z: 0 }, 3, 5), 'CanPlace the Woodworks').to.eq(true);
  });
  clickCell(PLACEMENT_CELL.x, PLACEMENT_CELL.y);
  cy.get('img[alt="Woodworks"]').click(); // disarm
}

// Select the building and wait for the Working row (the panel mounts on
// selection; the row exists for family buildings at ANY build state — UD2).
function selectWorkingRow(): void {
  clickCell(PLACEMENT_CELL.x, PLACEMENT_CELL.y);
  cy.window().should((win: any) => {
    const panel = win.document.querySelector('[data-testid="selection-panel"]');
    expect(panel, 'panel mounted').to.not.be.null;
    expect(panel.querySelector('[data-testid="operational-row"]'), 'Working row present').to.not.be.null;
  });
}

function placedEntity(win: any): any {
  return win.__cw.services.EntityService.Instance.GetEntityAtPosition({ x: PLACEMENT_CELL.x, y: PLACEMENT_CELL.y, z: 0 });
}

function productionJobOf(win: any): any {
  const jobs = win.__cw.services.JobService.Instance.jobs as any[];
  return jobs.find((job: any) => job.constructor.name === 'ProductionJob');
}

function planksIn(win: any, building: any): number {
  return win.__cw.services.InventoryService.Instance.Count(building, PLANKS);
}

// The full production arc is up: site built, worker assigned, first planks
// produced (the dwarf is at the door processing).
function waitProductionStarted(): void {
  cy.window({ timeout: 300000 }).should((win: any) => {
    const job = productionJobOf(win);
    expect(job, 'production job registered').to.not.be.undefined;
    expect(job.dwarfs, 'worker assigned').to.have.length(1);
    expect(planksIn(win, placedEntity(win)), 'production started').to.be.greaterThan(0);
  });
}

describe('CAV-034 operational toggle (TC-E1..E5, E7)', () => {
  // TC-E1: the control exists, default On (AC1).
  it('E1: a built Woodworks shows the Working row, default On, native radios', () => {
    prep();
    placeWoodworks();
    selectWorkingRow();

    cy.window().should((win: any) => {
      const row = win.document.querySelector('[data-testid="operational-row"]');
      expect(row.getAttribute('data-operational')).to.eq('on');

      const radios = row.querySelectorAll('input[type="radio"]');
      expect(radios.length).to.eq(2);
      expect(radios[0].checked).to.eq(true);
      expect(radios[1].checked).to.eq(false);
      expect(row.querySelector('[role="radiogroup"]')).to.not.be.null;
      expect(row.textContent).to.contain('Working');
    });
  });

  // TC-E2 + TC-E3: OFF blocks assignment and freezes production — the
  // no-worker flavor (AC2/AC3). Toggling Off during construction is
  // race-free: the gate is structural (CanAssign false from the toggle
  // onward), so the job that registers at completion can never dispatch.
  it('E2/E3: Off during construction - the build finishes but nobody can work or produce', () => {
    prep();
    seedStorage(STORAGE_CELL.x, STORAGE_CELL.y, LOG, 40);
    cy.window().then((win: any) => {
      win.__cw.helpers.addDwarf(DWARF_CELL.x, DWARF_CELL.y);
    });

    placeWoodworks();
    selectWorkingRow();

    // The row is visible on the UNDER-CONSTRUCTION site (UD2: no build-state
    // filter) — the toggle lands before the production job even exists.
    cy.window().should((win: any) => {
      expect(placedEntity(win).state, 'still under construction at toggle time').to.be.lessThan(4);
    });
    cy.get('[data-testid="operational-row"] input[value="off"]').click();
    cy.window().should((win: any) => {
      expect(placedEntity(win).isOperational).to.eq(false);
      expect(win.document.querySelector('[data-testid="operational-row"]').getAttribute('data-operational')).to.eq('off');
    });

    // Assert — the builder completes the construction (not gated), the job
    // registers at state 4, and the same world's dwarf never takes it;
    // nothing is produced. Generous window: the full build plus several
    // dispatch opportunities the gate must refuse.
    cy.window({ timeout: 300000 }).should((win: any) => {
      const placed = placedEntity(win);
      expect(placed.state, 'construction completed (not gated)').to.eq(4);

      const job = productionJobOf(win);
      expect(job, 'the permanent job stays queued').to.not.be.undefined;
      expect(job.dwarfs, 'no worker assigned while Off').to.have.length(0);
      expect(planksIn(win, placed), 'nothing produced while Off').to.eq(0);
      expect(win.__cw.services.EntityService.Instance.dwarfs.length, 'a live dwarf is in the world').to.eq(1);
    });
  });

  // TC-E4: mid-shift OFF — the make-or-break wedge proof (AC5): the
  // in-progress step completes, the worker is released at that boundary,
  // the slot frees, production freezes with stock held (progress kept).
  it('E4: toggle Off mid-shift - the finishing dwarf is released at the boundary and production freezes', () => {
    prep();
    seedStorage(STORAGE_CELL.x, STORAGE_CELL.y, LOG, 40);
    cy.window().then((win: any) => {
      win.__cw.helpers.addDwarf(DWARF_CELL.x, DWARF_CELL.y);
    });
    placeWoodworks();
    waitProductionStarted();

    // Act — toggle Off under the working dwarf.
    cy.get('[data-testid="operational-row"] input[value="off"]').click();
    cy.window().should((win: any) => {
      expect(placedEntity(win).isOperational).to.eq(false);
    });

    // The finishing dwarf completes its in-progress step and is released at
    // that boundary (the release is evaluated lazily at the next goal
    // boundary; a log cycle is 30 s of sim time — give several cycles).
    cy.window({ timeout: 180000 }).should((win: any) => {
      expect(productionJobOf(win).dwarfs, 'worker released at the boundary').to.have.length(0);
    });

    // Freeze: capture the stock at release, then sample across a window —
    // nothing consumed, nothing produced, and no re-assignment while Off.
    let frozenCount = -1;
    cy.window().then((win: any) => {
      frozenCount = planksIn(win, placedEntity(win));
      expect(frozenCount, 'planks produced up to the boundary').to.be.greaterThan(0);
    });
    cy.wait(8000);
    cy.window().should((win: any) => {
      expect(planksIn(win, placedEntity(win)), 'stock frozen while Off').to.eq(frozenCount);
      expect(productionJobOf(win).dwarfs, 'no re-assignment while Off').to.have.length(0);
    });
  });

  // TC-E5: ON resumes (AC4) — the freed slot re-opens, the idle worker is
  // re-assigned, and production passes the frozen stock (kept progress
  // turns into new planks; nothing was duplicated or lost).
  it('E5: toggle back On - the freed slot re-opens and production resumes', () => {
    prep();
    seedStorage(STORAGE_CELL.x, STORAGE_CELL.y, LOG, 40);
    cy.window().then((win: any) => {
      win.__cw.helpers.addDwarf(DWARF_CELL.x, DWARF_CELL.y);
    });
    placeWoodworks();
    waitProductionStarted();

    // Off first (the precondition state), through the same release arc as E4.
    cy.get('[data-testid="operational-row"] input[value="off"]').click();
    cy.window({ timeout: 180000 }).should((win: any) => {
      expect(productionJobOf(win).dwarfs, 'worker released while Off').to.have.length(0);
    });

    let frozenCount = -1;
    cy.window().then((win: any) => {
      frozenCount = planksIn(win, placedEntity(win));
      expect(frozenCount, 'stock kept across the Off window').to.be.greaterThan(0);
    });

    // Act — toggle back On.
    cy.get('[data-testid="operational-row"] input[value="on"]').click();
    cy.window().should((win: any) => {
      expect(win.document.querySelector('[data-testid="operational-row"]').getAttribute('data-operational')).to.eq('on');
    });

    // Assert — the job re-opens and the worker returns; the first new
    // planks land past the frozen stock.
    cy.window({ timeout: 300000 }).should((win: any) => {
      expect(productionJobOf(win).dwarfs, 'worker re-assigned after On').to.have.length(1);
    });
    cy.window({ timeout: 300000 }).should((win: any) => {
      expect(planksIn(win, placedEntity(win)), 'production resumed past the frozen stock').to.be.greaterThan(frozenCount);
    });
  });

  // TC-E7 (family space): the inert mine toggles; the storage never shows
  // the row (AC6 negative space on the real DOM).
  it('E7: a GoldMine shows the Working row (inert but toggleable); a storage house never does', () => {
    prep();

    // Place a Goldmine on the proven cell (factories and mines share the
    // placement strip; the mine completes at its own state 6).
    cy.get('img[alt="Gold Mine"]').click();
    clickCell(PLACEMENT_CELL.x, PLACEMENT_CELL.y);
    cy.get('img[alt="Gold Mine"]').click(); // disarm

    // Select the inert mine once placed (row visible even under
    // construction — UD2: no build-state filter).
    clickCell(PLACEMENT_CELL.x, PLACEMENT_CELL.y);
    cy.window().should((win: any) => {
      const panel = win.document.querySelector('[data-testid="selection-panel"]');
      expect(panel.getAttribute('data-entity-view')).to.eq('building');
      const row = panel.querySelector('[data-testid="operational-row"]');
      expect(row, 'inert mine shows the Working row').to.not.be.null;
      expect(row.getAttribute('data-operational')).to.eq('on');
    });

    // Toggle it — persists the flag, no world change (D6).
    cy.get('[data-testid="operational-row"] input[value="off"]').click();
    cy.window().should((win: any) => {
      const placed = win.__cw.services.EntityService.Instance.GetEntityAtPosition({ x: PLACEMENT_CELL.x, y: PLACEMENT_CELL.y, z: 0 });
      expect(placed.isOperational).to.eq(false);
      const jobs = win.__cw.services.JobService.Instance.jobs as any[];
      expect(jobs.filter((job: any) => job.constructor.name === 'ProductionJob')).to.have.length(0);
    });

    // The storage negative space: seed one and select it — no row.
    cy.window().then((win: any) => {
      win.__cw.helpers.seedStorage(STORAGE_CELL.x, STORAGE_CELL.y, LOG, 5);
    });
    clickCell(STORAGE_CELL.x, STORAGE_CELL.y);
    cy.window().should((win: any) => {
      const panel = win.document.querySelector('[data-testid="selection-panel"]');
      expect(panel.querySelector('[data-testid="operational-row"]'), 'no Working row on a storage').to.be.null;
    });
  });
});
