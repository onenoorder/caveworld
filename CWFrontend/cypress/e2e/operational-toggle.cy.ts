import { clickCell, seedStorage } from '../support/e2e';

// CAV-034 E2E — the On/Off operational toggle (test design TC-E1..E5, E7):
//   select a built Woodworks → Working row present, default On (E1)
//   → toggle Off → the idle dwarf never starts working it (E2)
//   → slot rows hold still with no worker (E3)
//   → toggle back On → production resumes from kept progress (E4/E5).
// E7 pins the inert-mine negative/positive space: a GoldMine shows the row
// and toggles, a storage house never does.
//
// Determinism pattern (goods-prep/woodworks-production precedents): clear
// the boot dwarf and park the spawner; place on the proven buildable strip;
// seed logs into a storage on the proven strip cells. ItemIds literals (the
// enum is not on the __cw hook): Log = 10, Planks = 0.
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

// Place a Woodworks on the proven cell (arm → click → disarm) and wait for
// real completion: the panel's Working row is asserted on the BUILT
// building (the production job exists from state 4).
function placeWoodworks(): void {
  cy.get('img[alt="Woodworks"]').click();
  clickCell(PLACEMENT_CELL.x, PLACEMENT_CELL.y);
  cy.get('img[alt="Woodworks"]').click(); // disarm

  cy.window({ timeout: 300000 }).should((win: any) => {
    const placed = win.__cw.services.EntityService.Instance.GetEntityAtPosition({ x: PLACEMENT_CELL.x, y: PLACEMENT_CELL.y, z: 0 });
    expect(placed.state, 'Woodworks completed').to.eq(4);
  });
}

// Select the Woodworks and return the Working row's live state.
function selectAndReadOperational(): void {
  clickCell(PLACEMENT_CELL.x, PLACEMENT_CELL.y);
  cy.window().should((win: any) => {
    const panel = win.document.querySelector('[data-testid="selection-panel"]');
    expect(panel, 'panel mounted').to.not.be.null;
    const row = panel.querySelector('[data-testid="operational-row"]');
    expect(row, 'Working row present').to.not.be.null;
  });
}

describe('CAV-034 operational toggle (TC-E1..E5, E7)', () => {
  // TC-E1: the control exists, default On (AC1).
  it('E1: a built Woodworks shows the Working row, default On, native radios', () => {
    prep();
    placeWoodworks();
    selectAndReadOperational();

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

  // TC-E2 + TC-E3: OFF blocks assignment and freezes production (AC2/AC3).
  it('E2/E3: toggle Off with no worker - no dwarf takes the job and the slots hold still', () => {
    prep();
    seedStorage(STORAGE_CELL.x, STORAGE_CELL.y, LOG, 40);
    placeWoodworks();
    selectAndReadOperational();

    // Act — toggle Off through the real radio (the player path).
    cy.get('[data-testid="operational-row"] input[value="off"]').click();
    cy.window().should((win: any) => {
      const row = win.document.querySelector('[data-testid="operational-row"]');
      expect(row.getAttribute('data-operational')).to.eq('off');
      const placed = win.__cw.services.EntityService.Instance.GetEntityAtPosition({ x: PLACEMENT_CELL.x, y: PLACEMENT_CELL.y, z: 0 });
      expect(placed.isOperational).to.eq(false);
    });

    // Assert — across a window long enough for an idle dwarf to cross the
    // map repeatedly, the job is never dispatched (E2/AC2).
    cy.wait(6000);
    cy.window().should((win: any) => {
      const jobs = win.__cw.services.JobService.Instance.jobs as any[];
      const productionJob = jobs.find((job: any) => job.constructor.name === 'ProductionJob');
      expect(productionJob, 'the permanent job stays queued').to.not.be.undefined;
      expect(productionJob.dwarfs, 'no worker assigned while Off').to.have.length(0);

      const placed = win.__cw.services.EntityService.Instance.GetEntityAtPosition({ x: PLACEMENT_CELL.x, y: PLACEMENT_CELL.y, z: 0 });
      expect(win.__cw.services.InventoryService.Instance.Count(placed, PLANKS), 'nothing produced while Off').to.eq(0);
    });
  });

  // TC-E4 + TC-E5: ON resumes (AC4) — toggle back and the first planks
  // land; production runs from kept progress (nothing was produced while
  // Off, so there is nothing to duplicate).
  it('E5: toggle back On - a dwarf is assigned and production resumes', () => {
    prep();
    seedStorage(STORAGE_CELL.x, STORAGE_CELL.y, LOG, 40);
    placeWoodworks();
    selectAndReadOperational();

    // Off first (the precondition state).
    cy.get('[data-testid="operational-row"] input[value="off"]').click();
    cy.window().should((win: any) => {
      const placed = win.__cw.services.EntityService.Instance.GetEntityAtPosition({ x: PLACEMENT_CELL.x, y: PLACEMENT_CELL.y, z: 0 });
      expect(placed.isOperational).to.eq(false);
    });
    cy.wait(3000);
    cy.window().should((win: any) => {
      const placed = win.__cw.services.EntityService.Instance.GetEntityAtPosition({ x: PLACEMENT_CELL.x, y: PLACEMENT_CELL.y, z: 0 });
      expect(win.__cw.services.InventoryService.Instance.Count(placed, PLANKS)).to.eq(0);
    });

    // Act — toggle back On.
    cy.get('[data-testid="operational-row"] input[value="on"]').click();
    cy.window().should((win: any) => {
      const row = win.document.querySelector('[data-testid="operational-row"]');
      expect(row.getAttribute('data-operational')).to.eq('on');
    });

    // Assert — within the production physics window the job is assigned
    // and the first planks land (E5/AC4; the fetch/process loop of the
    // woodworks-production spec, restarted by the toggle).
    cy.window({ timeout: 300000 }).should((win: any) => {
      const jobs = win.__cw.services.JobService.Instance.jobs as any[];
      const productionJob = jobs.find((job: any) => job.constructor.name === 'ProductionJob');
      expect(productionJob.dwarfs, 'a worker took the reopened job').to.have.length(1);

      const placed = win.__cw.services.EntityService.Instance.GetEntityAtPosition({ x: PLACEMENT_CELL.x, y: PLACEMENT_CELL.y, z: 0 });
      expect(win.__cw.services.InventoryService.Instance.Count(placed, PLANKS), 'production resumed').to.be.greaterThan(0);
    });
  });

  // TC-E7 (family space): the inert mine toggles; the storage never shows
  // the row (AC6 negative space on the real DOM).
  it('E7: a GoldMine shows the Working row (inert but toggleable); a storage house never does', () => {
    prep();

    // Place a Goldmine on the proven cell (it is buildable — factories and
    // mines share the placement strip; the mine completes at its own state 6).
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
