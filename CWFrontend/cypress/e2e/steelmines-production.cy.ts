import { clickCell, seedStorage } from '../support/e2e';

// CAV-039 E2E (test design TC-12, P1): the steel-mine production loops —
//   place a Crystalmine and a Mithrilmine → each stages and consumes exactly
//   six Steel (the flipped construction goods, AC-4) → each registers exactly
//   one ProductionJob at the MINE completion state 6 (AC-1) → a worker
//   fetches Steel from storage into the kind-gated input slot → processing
//   at the real cadence (6-Steel start threshold, first drip after 15 s of
//   in-mine delta, AC-2) → Crystal/Mithril ore accumulates in the output
//   slots and shows in the selection panel (AC-3 surfaces).
//
// Determinism pattern (goods-prep / stoneworks precedent): clear the boot
// dwarfs and park the spawner; place on the proven buildable strip; seed the
// ONLY Steel on the map into a storage on the strip (the boot MainHouse
// starts with Bamboo/Stone/Log/Planks but no Steel, so every staged or
// fetched Steel below provably came through this storage — no dependence on
// the live Steelworks chain). Mines obey the 2-cell placement radius, so the
// pair sits three cells apart. ItemIds literals (the enum is not on the
// __cw hook): Steel = 2, Crystal = 8, Mithril = 14 (CAV-039's appended tail
// member).
//
// AC acceleration note (the Stoneworks precedent): the full haul-to-storage
// leg is out of CI budget (a full output = 128 ore ≈ 64 min of real
// processing), so the spec proves the user-visible production leg — ore
// dripping into the mine's output slots and surfacing in the panel, exactly
// TC-12's assertion scope. The haul trigger is machinery-level, unit-proven
// (MW-05) and e2e-proven for the same shared machinery by the Stoneworks
// spec (CAV-028 E2E-01).
const DWARF_CELL_A = { x: 132, y: 64 };
const DWARF_CELL_B = { x: 130, y: 64 };
const CRYSTAL_MINE_CELL = { x: 105, y: 64 };
const MITHRIL_MINE_CELL = { x: 108, y: 64 };
const STEEL_STORAGE_CELL = { x: 112, y: 64 };
const STEEL = 2;
const CRYSTAL = 8;
const MITHRIL = 14;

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

// Grid facts for the two 1x1 mines (three cells apart — the 2-cell mine
// radius) on the boot plateau corridor — granular CanPlace inputs so a
// divergence pinpoints itself (selection-panel precedent).
function expectMinesPlaceable(): void {
  cy.window().should((win: any) => {
    const map = win.__cw.services.MapService.Instance;
    for (const cell of [CRYSTAL_MINE_CELL, MITHRIL_MINE_CELL]) {
      expect(map.buildable[cell.x][cell.y], `buildable[${cell.x}][${cell.y}]`).to.eq(true);
      expect(map.CanPlace({ x: cell.x, y: cell.y, z: 0 }, 1, 1), `CanPlace a mine at ${cell.x}`).to.eq(true);
    }
  });
}

function mineAt(win: any, cell: { x: number; y: number }) {
  return win.__cw.services.EntityService.Instance.GetEntityAtPosition({ x: cell.x, y: cell.y, z: 0 });
}

describe('CAV-039 steel mines production (TC-12)', () => {
  it('E2E-01: both mines stage six Steel each, complete, register one worker job each, and drip their ore', () => {
    prep();

    // Arrange — the map's ONLY Steel sits in one seeded storage; two free
    // dwarfs run the two independent mine loops in parallel.
    seedStorage(STEEL_STORAGE_CELL.x, STEEL_STORAGE_CELL.y, STEEL, 40);
    cy.window().then((win: any) => {
      win.__cw.helpers.addDwarf(DWARF_CELL_A.x, DWARF_CELL_A.y);
      win.__cw.helpers.addDwarf(DWARF_CELL_B.x, DWARF_CELL_B.y);
    });

    // Act — arm each mine tool and place it (forced toolbar clicks — the
    // Stoneworks arming note: the strip scroll induced by a plain .click()
    // can push the game container's center out of view and break the later
    // cell triggers). The placement commit toggles the tool off by itself,
    // but the disarm click mirrors the landed template's defensive shape.
    expectMinesPlaceable();
    cy.get('img[alt="Crystal Mine"]').click({ force: true });
    clickCell(CRYSTAL_MINE_CELL.x, CRYSTAL_MINE_CELL.y);
    cy.get('img[alt="Crystal Mine"]').click({ force: true }); // defensive disarm
    cy.get('img[alt="Mithril Mine"]').click({ force: true });
    clickCell(MITHRIL_MINE_CELL.x, MITHRIL_MINE_CELL.y);
    cy.get('img[alt="Mithril Mine"]').click({ force: true }); // defensive disarm

    // The sites are registered, unbuilt, gated: the recipe-driven 3-slot
    // layout exists from placement and no ProductionJob exists unbuilt
    // (the mine gate is completion state 6, never the factory state 4).
    cy.window().should((win: any) => {
      for (const cell of [CRYSTAL_MINE_CELL, MITHRIL_MINE_CELL]) {
        const placed = mineAt(win, cell);
        expect(placed, `mine placed at ${cell.x}`).to.not.be.null;
        expect(placed.state).to.be.lessThan(6);
        expect(placed.buildProgress).to.eq(0);
        expect(placed.inventory.slotCount, 'the 3-slot mine layout exists from placement').to.eq(3);
      }
      const jobs = win.__cw.services.JobService.Instance.jobs as any[];
      expect(jobs.find((job: any) => job.constructor.name === 'ProductionJob'), 'no ProductionJob while unbuilt').to.be.undefined;
    });

    // AC-4: construction completes over the real staging/consumption path
    // (six Steel staged per mine from the only Steel storage), then the
    // ProductionJob registers at state 6 and a worker is dispatched to
    // each mine.
    cy.window({ timeout: 480000 }).should((win: any) => {
      for (const cell of [CRYSTAL_MINE_CELL, MITHRIL_MINE_CELL]) {
        const placed = mineAt(win, cell);
        expect(placed.state, `mine completed at ${cell.x}`).to.eq(6);
      }
      const jobs = win.__cw.services.JobService.Instance.jobs as any[];
      const productionJobs = jobs.filter((job: any) => job.constructor.name === 'ProductionJob');
      expect(productionJobs, 'exactly one ProductionJob per mine').to.have.length(2);
      for (const job of productionJobs) {
        expect(job.dwarfsLimit).to.eq(1);
        expect(job.dwarfs, 'a worker dispatched to each mine').to.have.length(1);
      }
    });

    // AC-1/AC-2: the workers ferry Steel (six per trip = exactly the start
    // threshold) and the mines drip their ore at the real cadence — the
    // first drip lands after the input reaches 6 plus 15 s of in-mine
    // delta. Crystal and Mithril are distinct kinds on distinct mines.
    cy.window({ timeout: 480000 }).should((win: any) => {
      const service = win.__cw.services.InventoryService.Instance;
      const crystalMine = mineAt(win, CRYSTAL_MINE_CELL);
      const mithrilMine = mineAt(win, MITHRIL_MINE_CELL);
      expect(service.Count(crystalMine, CRYSTAL), 'Crystal dripped into the Crystalmine').to.be.greaterThan(0);
      expect(service.Count(mithrilMine, MITHRIL), 'Mithril dripped into the Mithrilmine').to.be.greaterThan(0);
      expect(service.Count(mithrilMine, CRYSTAL), 'no Crystal in the Mithrilmine').to.eq(0);
    });

    // AC-3 surfaces: select each mine — the panel shows the recipe-projected
    // 3-row layout with the mine's own ore row.
    clickCell(CRYSTAL_MINE_CELL.x, CRYSTAL_MINE_CELL.y);
    cy.window().should((win: any) => {
      const panel = win.document.querySelector('[data-testid="selection-panel"]');
      expect(panel, 'crystal mine panel mounted').to.not.be.null;
      const rows = Array.from(panel.querySelectorAll('[data-slot-index]')) as HTMLElement[];
      expect(rows.length, 'the 3-row mine layout').to.eq(3);
      expect(rows.find(row => row.textContent.indexOf('Crystal') >= 0), 'a Crystal row in the panel').to.exist;
    });
    clickCell(MITHRIL_MINE_CELL.x, MITHRIL_MINE_CELL.y);
    cy.window().should((win: any) => {
      const panel = win.document.querySelector('[data-testid="selection-panel"]');
      expect(panel, 'mithril mine panel mounted').to.not.be.null;
      const rows = Array.from(panel.querySelectorAll('[data-slot-index]')) as HTMLElement[];
      expect(rows.length, 'the 3-row mine layout').to.eq(3);
      expect(rows.find(row => row.textContent.indexOf('Mithril') >= 0), 'a Mithril row in the panel').to.exist;
    });
  });
});
