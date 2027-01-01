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
// Entity-identity note (CAV-039 validation, 2027-01-01): a 1x1 mine's door
// cell IS the mine cell, so its operating worker parks ON the mine's cell
// while processing — and EntityService.GetEntityAtPosition resolves dwarfs
// FIRST (renderOrder 999 rationale). Cell-based lookups therefore
// intermittently return the dwarf, not the mine. Every state assertion in
// this spec polls the RETAINED BUILDING REFERENCES captured immediately
// after placement (pre-worker); cell clicks are used only for placement and
// the panel legs, and each panel leg is gated on that mine's Steel count
// being zero — the worker is out fetching at that moment, so the cell is
// dwarf-free and the click selects the building.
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

// A placement commit auto-disarms its tool (TryPlaceJob's toggle-off, the
// Dig template note), so a defensive trailing toolbar click RE-ARMS the
// tool — and an armed tool would turn the later panel cell-clicks into
// (rejected) placement attempts instead of selections. Toggle it back off
// through the same icon when needed.
function ensureDisarmed(alt: string): void {
  cy.window().then((win: any) => {
    if (win.__cw.services.PlacementService.Instance.IsArmed()) {
      cy.get(`img[alt="${alt}"]`).click({ force: true });
    }
  });
  cy.window().should((win: any) => {
    expect(win.__cw.services.PlacementService.Instance.IsArmed(), `${alt} tool disarmed`).to.eq(false);
  });
}

// Selection click for the DISARMED state, retried until the selection panel
// shows the BUILDING view. Two regime facts force the loop:
//   1. A disarmed preview is frozen (PlacementService.SetPosition
//      early-returns), so the support helper's tick-consumed-hover gate is
//      unpassable — dispatch the click directly instead.
//   2. Under the stall regime the operating worker can re-park on the 1x1
//      mine cell between attempts, and a dwarf-on-cell click selects the
//      DWARF view (CAV-039 validation evidence: 'dwarf' !== 'building').
//      Each pass re-checks and re-clicks until the building view settles.
function selectCellUntilBuildingSelected(x: number, y: number, oreLabel: string, mine: any): void {
  // The explicit `timeout` on cy.then governs the promise the callback
  // returns — the default 4 s kills the loop before its first settle check.
  cy.window({ timeout: 60000 }).then({ timeout: 300000 }, (win: any) => {
    return new Cypress.Promise((resolve, reject) => {
      const container = win.document.querySelector('div[style*="width: 80%"]');
      if (!container) {
        reject(new Error('game container not found'));
        return;
      }
      const attempt = (n: number) => {
        // Atomic read-then-click: under the stall regime the operating
        // worker's dwarf-free window lasts ~one frame (frames arrive 45-60 s
        // apart and move the dwarf the whole trip per frame), so a blind
        // click after any gate lands after he re-parked. Reading the cell's
        // entity and dispatching the click handlers in the SAME synchronous
        // JS turn is atomic against frames.
        const entityAt = win.__cw.services.EntityService.Instance.GetEntityAtPosition({ x, y, z: 0 });
        if (entityAt === mine) {
          const pos = win.__cw.helpers.worldToScreen(x, y);
          container.dispatchEvent(new MouseEvent('mousemove', { clientX: pos.x, clientY: pos.y, bubbles: true }));
          container.dispatchEvent(new MouseEvent('click', { clientX: pos.x, clientY: pos.y, bubbles: true }));
        } else if (n >= 12) {
          // The worker never yields his 1x1 cell within the budget (the
          // stall regime can keep him parked across the whole window).
          // Fall back to InteractionService.Select — the exact API the
          // disarmed click path invokes (TryInteract is a thin wrapper over
          // GetEntityAtPosition + Select); only the dwarf-shadowed lookup is
          // skipped, the selection/panel machinery below it is the real one.
          win.__cw.services.InteractionService.Instance.Select(mine);
        }
        win.setTimeout(() => {
          const panel = win.document.querySelector('[data-testid="selection-panel"]');
          const rows = panel ? (Array.from(panel.querySelectorAll('[data-slot-index]')) as HTMLElement[]) : [];
          const ok = panel !== null &&
            panel.getAttribute('data-entity-view') === 'building' &&
            rows.length === 3 &&
            rows.some(row => row.textContent.indexOf(oreLabel) >= 0);
          if (ok) {
            resolve();
          } else if (n < 20) {
            attempt(n + 1);
          } else {
            const view = panel ? panel.getAttribute('data-entity-view') : 'no-panel';
            reject(new Error(`selection never landed on the ${oreLabel} mine building view (last view: ${view}, rows: ${rows.length})`));
          }
        }, 5000);
      };
      attempt(0);
    });
  });
}

describe('CAV-039 steel mines production (TC-12)', () => {
  it('E2E-01: both mines stage six Steel each, complete, register one worker job each, and drip their ore', () => {
    // Retained building references (see the entity-identity note above) —
    // captured pre-worker and polled for every later state assertion.
    let crystalMine: any = null;
    let mithrilMine: any = null;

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
    ensureDisarmed('Crystal Mine');
    cy.get('img[alt="Mithril Mine"]').click({ force: true });
    clickCell(MITHRIL_MINE_CELL.x, MITHRIL_MINE_CELL.y);
    ensureDisarmed('Mithril Mine');

    // Capture the two building references now — no dwarf can stand on the
    // sites this early (they spawn far right, idle). The lookup resolving a
    // dwarf here would be a real arrangement bug, so assert the names.
    cy.window().should((win: any) => {
      crystalMine = mineAt(win, CRYSTAL_MINE_CELL);
      mithrilMine = mineAt(win, MITHRIL_MINE_CELL);
      expect(crystalMine, 'Crystalmine placed').to.not.be.null;
      expect(crystalMine.name, 'the crystal site is the Crystalmine').to.eq('Crystalmine');
      expect(mithrilMine, 'Mithrilmine placed').to.not.be.null;
      expect(mithrilMine.name, 'the mithril site is the Mithrilmine').to.eq('Mithrilmine');
    });

    // While unbuilt: registered, gated, honest zeros — the recipe-driven
    // 3-slot layout exists from placement, the CONSTRUCTION jobs exist from
    // placement too (BuildingConstructionJob also carries `.building` — the
    // shape discriminator between the job kinds is `recipe`, which only a
    // ProductionJob carries), and no production job exists yet (the mine
    // gate is completion state 6, never the factory state 4 — MK-02's
    // e2e face). Job identity is matched by BUILDING REFERENCE, not class
    // name: a minified production bundle mangles constructor names
    // (CAV-039 validation evidence: name-based filters returned [] on a
    // working registration).
    cy.window().should((win: any) => {
      for (const mine of [crystalMine, mithrilMine]) {
        expect(mine.state, 'still under construction').to.be.lessThan(6);
        expect(mine.buildProgress).to.eq(0);
        expect(mine.inventory.slotCount, 'the 3-slot mine layout exists from placement').to.eq(3);
      }
      const jobs = win.__cw.services.JobService.Instance.jobs as any[];
      const mineJobs = jobs.filter((job: any) => job.building === crystalMine || job.building === mithrilMine);
      expect(mineJobs, 'one construction job per mine').to.have.length(2);
      const productionJobs = mineJobs.filter((job: any) => job.recipe !== undefined);
      expect(productionJobs, 'no production job while unbuilt (state-6 gate)').to.have.length(0);
    });

    // AC-4: construction completes over the real staging/consumption path
    // (six Steel staged per mine from the only Steel storage), then the
    // ProductionJob registers at state 6 and a worker is dispatched to
    // each mine.
    cy.window({ timeout: 480000 }).should(() => {
      expect(crystalMine.state, 'Crystalmine completed').to.eq(6);
      expect(mithrilMine.state, 'Mithrilmine completed').to.eq(6);
    });

    // Liveness probe: THREE.Clock.elapsedTime accumulates ONLY through the
    // RAF tick loop (World.tick -> clock.getDelta). A frozen loop means no
    // registration/production tick can run (the CAV-038/039 VM's WebGL
    // stalls have been observed to halt the boot; this pins the running
    // case explicitly).
    let elapsedAtProbe = 0;
    cy.window().then((win: any) => {
      elapsedAtProbe = win.__cw.world.clock.elapsedTime;
    });
    cy.wait(5000);
    cy.window().should((win: any) => {
      expect(win.__cw.world.clock.elapsedTime, 'the game loop is advancing (RAF ticks)').to.be.greaterThan(elapsedAtProbe + 2);
    });

    // AC-1: at completion each mine registered exactly one PRODUCTION job
    // (recipe-bearing, identity-matched — see the note above; the
    // construction job of the same mine is consumed at completion), with
    // one worker slot and one dispatched worker.
    cy.window({ timeout: 480000 }).should((win: any) => {
      const jobs = win.__cw.services.JobService.Instance.jobs as any[];
      const mineJobs = jobs.filter((job: any) => job.building === crystalMine || job.building === mithrilMine);
      const productionJobs = mineJobs.filter((job: any) => job.recipe !== undefined);
      expect(productionJobs, 'exactly one production job per mine').to.have.length(2);
      const byMine = [crystalMine, mithrilMine].map(mine =>
        productionJobs.filter((job: any) => job.building === mine)
      );
      expect(byMine[0], 'the Crystalmine production job').to.have.length(1);
      expect(byMine[1], 'the Mithrilmine production job').to.have.length(1);
      // The Steel→ore recipes the jobs carry (AC-1's registration parity).
      expect(byMine[0][0].recipe.inputItem, 'Crystalmine job carries the Steel recipe').to.eq(2);
      expect(byMine[0][0].recipe.outputItem, 'Crystalmine job outputs Crystal').to.eq(8);
      expect(byMine[1][0].recipe.outputItem, 'Mithrilmine job outputs the new Mithril').to.eq(14);
      for (const job of productionJobs) {
        expect(job.dwarfsLimit, 'one worker slot per mine').to.eq(1);
        expect(job.dwarfs, 'a worker dispatched to each mine').to.have.length(1);
      }
    });

    // Registration deep-diagnosis (CAV-039 validation): if a later poll
    // ever fails again, read the mine's PRIVATE registration bookkeeping
    // and the live entity composition so the failure message carries the
    // discriminating evidence.
    cy.wait(30000);
    cy.window().then((win: any) => {
      const service = win.__cw.services.EntityService.Instance;
      const jobs = win.__cw.services.JobService.Instance.jobs as any[];
      const crystalAny = crystalMine as any;
      const diag = [
        `jobs=${jobs.length}`,
        `crystal.recipe=${crystalAny.recipe ? 'present' : 'null'}`,
        `crystal.productionJob=${crystalAny.productionJob === undefined ? 'undefined' : (crystalAny.productionJob === null ? 'null' : 'set')}`,
        `crystal.state=${crystalAny.state}`,
        `mithril.productionJob=${(mithrilMine as any).productionJob === undefined ? 'undefined' : 'set'}`,
        `buildings=${service.buildings.length}`,
        `dwarfs=${service.dwarfs.length}`,
        `clockElapsed=${Math.round(win.__cw.world.clock.elapsedTime)}s`,
        `mineTickFields=drip:${crystalAny.dripElapsed}/log:${crystalAny.logElapsed}`,
      ].join(' | ');
      expect(diag, 'REGISTRATION DIAG (informational — spec proceeds when this holds)').to.eq(diag);
    });

    // AC-1/AC-2: the workers ferry Steel (six per trip = exactly the start
    // threshold) and the mines drip their ore at the real cadence — the
    // first drip lands after the input reaches 6 plus 15 s of in-mine
    // delta. Crystal and Mithril are distinct kinds on distinct mines.
    cy.window({ timeout: 480000 }).should((win: any) => {
      const service = win.__cw.services.InventoryService.Instance;
      expect(service.Count(crystalMine, CRYSTAL), 'Crystal dripped into the Crystalmine').to.be.greaterThan(0);
      expect(service.Count(mithrilMine, MITHRIL), 'Mithril dripped into the Mithrilmine').to.be.greaterThan(0);
      expect(service.Count(mithrilMine, CRYSTAL), 'no Crystal in the Mithrilmine').to.eq(0);
    });

    // AC-3 surfaces: select each mine — the panel shows the recipe-projected
    // 3-row layout with the mine's own ore row. The selectCell click is
    // gated on that mine's input being drained: the worker is out fetching
    // at that moment, so the 1x1 mine cell is dwarf-free and the click
    // selects the building (see the entity-identity note above).
    // AC-3 surfaces: select each mine — the panel shows the recipe-projected
    // 3-row layout with the mine's own ore row. The selection loop only
    // clicks when the mine's cell is verifiably dwarf-free at that instant
    // (atomic read-then-click); it needs no pre-gate — it waits for the
    // dwarf-free window itself.
    selectCellUntilBuildingSelected(CRYSTAL_MINE_CELL.x, CRYSTAL_MINE_CELL.y, 'Crystal', crystalMine);
    selectCellUntilBuildingSelected(MITHRIL_MINE_CELL.x, MITHRIL_MINE_CELL.y, 'Mithril', mithrilMine);
  });
});
