import { clickCell, seedStorage } from '../support/e2e';

// CAV-028 E2E — the second working production loop (test design TC-E2E1, P0):
//   direct a dig → the digger accrues stones (1 per 3 cells) and delivers 3
//   to the storage house → place a Stoneworks → a dwarf completes it →
//   exactly one worker acquires the production job → stones are fetched from
//   storage into the kind-gated input slots → processing (45 s per stone, the
//   real delta cadence) → hauled Bricks appear in the storage panel.
//
// Determinism pattern (goods-prep / woodworks precedent): clear the boot
// dwarf and park the spawner; place on the proven buildable strip; seed
// stones into a storage on the proven strip cells. ItemIds literals (the
// enum is not on the __cw hook): Stone = 1, Brick = 11.
//
// AC-5 acceleration: the landed haul trigger is a full output (128 = 2 slots
// × 64) — waiting for 128 × 45 s of real processing is out of CI budget, so
// the output is filled through the real InventoryService hook (the same
// seeded-state family as seedStorage) and the spec proves the user-visible
// haul leg: worker trips ≤ 6 bricks each to the storage. The 45 s boundary
// itself is unit-proven (TC-W1/W6) — one real stone is processed live in
// E2E-03's release phase.
// Boot plateau geometry (probed via the live buildable/workable maps — the
// "More space" boot strips): the y=64 corridor runs x105..132 with the
// MainHouse at x117..120, so the Stoneworks sits at the corridor's left end
// and the dig directive starts at the same corridor edge digging LEFT into
// rock. Three seeded storages flank the site (stones at 112, Bamboo at 114,
// Planks at 116 — footprints 2 wide each, no overlap with the 5-wide site):
// the construction goods stage fast from them, and the digger's delivered
// stones land in the nearest one (112). The dig commit auto-disarms the tool
// (TryPlaceJob's toggle-off), so no disarm click follows the strip.
const DWARF_CELL = { x: 132, y: 64 };
const PLACEMENT_CELL = { x: 107, y: 64 };
const STORAGE_CELL = { x: 112, y: 64 };
const BAMBOO_STORAGE_CELL = { x: 114, y: 64 };
const PLANKS_STORAGE_CELL = { x: 116, y: 64 };
const RELEASE_STORAGE_CELL = { x: 128, y: 64 }; // fresh storage for E2E-03's release leg
const DIG_START_CELL = { x: 105, y: 64 };
const DIG_END_CELL = { x: 96, y: 64 }; // 9 rock cells: grants at cells 3, 6, 9 → one 3-stone trip (1 stone per 3 dug cells)
const BAMBOO = 9;
const PLANKS = 0;
const STONE = 1;
const BRICK = 11;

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

// Grid facts for the 3x5 Stoneworks at the placement cell and the dig strip
// beside it — granular CanPlace inputs so a divergence pinpoints itself
// (selection-panel precedent).
function expectStoneworksPlaceable(): void {
  cy.window().should((win: any) => {
    const map = win.__cw.services.MapService.Instance;
    const px = PLACEMENT_CELL.x;
    const py = PLACEMENT_CELL.y;
    for (let x = px; x < px + 5; x++) {
      expect(map.buildable[x][py], `buildable[${x}][${py}]`).to.eq(true);
    }
    expect(map.CanPlace({ x: px, y: py, z: 0 }, 3, 5), 'CanPlace the Stoneworks').to.eq(true);
    expect(map.CanPlaceDigStart({ x: DIG_START_CELL.x, y: DIG_START_CELL.y, z: 0 }), 'CanPlaceDigStart the dig strip').to.eq(true);
    expect(map.CanPlaceDig({ x: DIG_END_CELL.x, y: DIG_END_CELL.y, z: 0 }), 'CanPlaceDig the dig end').to.eq(true);
  });
}
function entityAtPlacement(win: any) {
  return win.__cw.services.EntityService.Instance.GetEntityAtPosition({ x: PLACEMENT_CELL.x, y: PLACEMENT_CELL.y, z: 0 });
}

describe('CAV-028 Stoneworks production (TC-E2E1)', () => {
  // The P0 happy loop: dig directive → stone accrual + delivery trip →
  // placement → construction → one worker → fetch → process → haul.
  it('E2E-01: a digger delivers accrued stones, the Stoneworks completes, one worker runs it, bricks reach storage', () => {
    prep();

    // Arrange — storages seeded on the corridor: stones for the fetch leg,
    // Bamboo + Planks for the construction goods staging (the site stages
    // fast from the flanks instead of the distant MainHouse fallback); one
    // free dwarf (it digs, delivers, then builds and operates). The seed
    // baseline is captured so the delivery assertion proves GROWTH (the
    // digger's 3-stone trip), not the pre-seeded stock.
    seedStorage(STORAGE_CELL.x, STORAGE_CELL.y, STONE, 40);
    seedStorage(BAMBOO_STORAGE_CELL.x, BAMBOO_STORAGE_CELL.y, BAMBOO, 40);
    seedStorage(PLANKS_STORAGE_CELL.x, PLANKS_STORAGE_CELL.y, PLANKS, 40);
    let seededStones = 0;
    cy.window().then((win: any) => {
      const storages = win.__cw.services.EntityService.Instance.buildings.filter(
        (b: any) => b.name === 'SmallStorageHouse'
      );
      seededStones = storages.reduce((sum: number, s: any) => sum + win.__cw.services.InventoryService.Instance.Count(s, STONE), 0);
      win.__cw.helpers.addDwarf(DWARF_CELL.x, DWARF_CELL.y);
    });

    // Act — arm the Dig tool and commit a 9-cell strip (start click, end
    // click). The commit toggles the tool off by itself — no disarm click
    // (a second click here would RE-ARM Dig). force:true on the toolbar
    // icons: the strip scroll induced by a plain .click() can push the game
    // container's center out of view and break the later cell triggers.
    cy.get('img[alt="Dig"]').click({ force: true });
    expectStoneworksPlaceable();
    clickCell(DIG_START_CELL.x, DIG_START_CELL.y);
    clickCell(DIG_END_CELL.x, DIG_END_CELL.y);

    // The dig job is queued and the tool is disarmed (the commit's toggle).
    cy.window().should((win: any) => {
      const jobs = win.__cw.services.JobService.Instance.jobs as any[];
      const digJob = jobs.find((job: any) => job.constructor.name === 'DigJob');
      expect(digJob, 'DigJob queued').to.not.be.undefined;
      expect(win.__cw.services.PlacementService.Instance.IsArmed(), 'Dig tool auto-disarmed by the commit').to.eq(false);
    });

    // AC-1/AC-2: the digger digs the strip (9 cells → grants at cells 3, 6,
    // 9), interrupts at 3 carried stones and delivers them to the nearest
    // storage house. Real dig cadence: ~30 s per cell plus the trip. The
    // assert proves growth over the seed baseline (the digger's trip), and
    // that the construction stones are still stocked (they are only staged
    // into the site after this poll can already have passed — both run in
    // parallel, so the poll asserts the SUM grows, never a fixed value).
    cy.window({ timeout: 720000 }).should((win: any) => {
      const storages = win.__cw.services.EntityService.Instance.buildings.filter(
        (b: any) => b.name === 'SmallStorageHouse'
      );
      const stones = storages.reduce((sum: number, s: any) => sum + win.__cw.services.InventoryService.Instance.Count(s, STONE), 0);
      expect(stones, `digger-delivered stones grew the storage stock (${seededStones} seeded)`).to.be.greaterThan(seededStones + 2);
    });

    // Act — arm the Stoneworks tool and place it on the proven cell
    // (forced toolbar clicks — see the Dig arming note above).
    cy.get('img[alt="Stoneworks"]').click({ force: true });
    clickCell(PLACEMENT_CELL.x, PLACEMENT_CELL.y);
    cy.get('img[alt="Stoneworks"]').click({ force: true }); // disarm

    // The site is registered, unbuilt, gated: buildProgress 0, no production
    // job effects while unbuilt (TC-E2E2's core folded in — nothing accepts
    // or processes before state 4), and the 4-slot layout exists from
    // placement (AC-6).
    cy.window().should((win: any) => {
      const placed = entityAtPlacement(win);
      expect(placed, 'Stoneworks placed').to.not.be.null;
      expect(placed.name).to.eq('Stoneworks');
      expect(placed.state).to.be.lessThan(4);
      expect(placed.buildProgress).to.eq(0);
      expect(placed.inventory.slotCount, 'the 4-slot layout exists from placement').to.eq(4);
      const jobs = win.__cw.services.JobService.Instance.jobs as any[];
      const productionJob = jobs.find((job: any) => job.constructor.name === 'ProductionJob');
      expect(productionJob, 'no ProductionJob while unbuilt').to.be.undefined;
    });

    // AC-3: construction completes over the real walk physics, then the
    // production job is registered and dispatched to exactly one dwarf.
    cy.window({ timeout: 480000 }).should((win: any) => {
      const placed = entityAtPlacement(win);
      expect(placed.state, 'Stoneworks completed').to.eq(4);

      const jobs = win.__cw.services.JobService.Instance.jobs as any[];
      const productionJob = jobs.find((job: any) => job.constructor.name === 'ProductionJob');
      expect(productionJob, 'ProductionJob registered at state 4').to.not.be.undefined;
      expect(productionJob.dwarfsLimit).to.eq(1);
      expect(productionJob.dwarfs, 'exactly one worker').to.have.length(1);
    });

    // AC-4: the worker fetches storage-mediated stones; the first real
    // processing boundary (45 s of in-building delta) lands exactly 1 brick
    // in the output slots.
    cy.window({ timeout: 480000 }).should((win: any) => {
      const placed = entityAtPlacement(win);
      const bricks = win.__cw.services.InventoryService.Instance.Count(placed, BRICK);
      expect(bricks, 'the first brick was processed').to.be.greaterThan(0);
    });

    // AC-5 acceleration: fill the output slots through the real
    // InventoryService hook — the landed haul trigger (a full output) fires
    // and the worker hauls bricks to the storage in ≤6 trips.
    cy.window().then((win: any) => {
      const placed = entityAtPlacement(win);
      const fill = win.__cw.services.InventoryService.Instance.Add(placed, BRICK, 128);
      expect(fill.accepted, 'output slots filled to the haul trigger').to.be.greaterThan(0);
    });

    cy.window({ timeout: 480000 }).should((win: any) => {
      const storages = win.__cw.services.EntityService.Instance.buildings.filter(
        (b: any) => b.name === 'SmallStorageHouse'
      );
      const totalBricks = storages.reduce((sum: number, s: any) => sum + win.__cw.services.InventoryService.Instance.Count(s, BRICK), 0);
      expect(totalBricks, 'hauled bricks reached the storage').to.be.greaterThan(0);
    });

    // AC-5/AC-6 surfaces: select the storage — a Brick row is visible in the
    // storage panel.
    clickCell(STORAGE_CELL.x, STORAGE_CELL.y);
    cy.window().should((win: any) => {
      const panel = win.document.querySelector('[data-testid="selection-panel"]');
      expect(panel, 'storage panel mounted').to.not.be.null;
      const rows = Array.from(panel.querySelectorAll('[data-slot-index]')) as HTMLElement[];
      const brickRow = rows.find(row => row.textContent.indexOf('Brick') >= 0);
      expect(brickRow, 'a Brick row is visible in the storage panel').to.exist;
    });
  });

  // TC-E2E2: pre-completion honesty — under construction the panel shows the
  // 4-row layout with honest zeros and nothing accepts or processes.
  it('E2E-02: under construction the panel shows honest zeros in the 4-row layout', () => {
    prep();

    cy.window().then((win: any) => {
      win.__cw.helpers.addDwarf(DWARF_CELL.x, DWARF_CELL.y);
    });

    // Act — place a Stoneworks with empty storages everywhere (forced
    // toolbar clicks — see the Dig arming note in E2E-01).
    cy.get('img[alt="Stoneworks"]').click({ force: true });
    clickCell(PLACEMENT_CELL.x, PLACEMENT_CELL.y);
    cy.get('img[alt="Stoneworks"]').click({ force: true });

    // While unbuilt: select the site — 4 slot rows, honest zeros, the
    // under-construction state row.
    clickCell(PLACEMENT_CELL.x, PLACEMENT_CELL.y);
    cy.window().should((win: any) => {
      const placed = entityAtPlacement(win);
      expect(placed.state, 'still under construction in this window').to.be.lessThan(4);

      const panel = win.document.querySelector('[data-testid="selection-panel"]');
      expect(panel, 'panel mounted').to.not.be.null;
      expect(panel.getAttribute('data-entity-view')).to.eq('building');

      const rows = panel.querySelectorAll('[data-slot-index]');
      expect(rows.length, 'one row per slot (2 input + 2 output)').to.eq(4);
      for (const row of rows) {
        expect(row.textContent.indexOf('0/64'), `honest zero on ${row.getAttribute('data-slot-index')}`).to.be.greaterThan(-1);
      }
      expect(panel.querySelector('[data-building-state]').getAttribute('data-building-state')).to.eq('under-construction');
    });
  });

  // TC-E2E3: the wait-release proof — with no stones stocked anywhere,
  // nothing is fetched or produced; seeding stones releases the fetch leg
  // (the worker idles, never stuck). Construction goods are staged from the
  // flank storages (one dwarf would otherwise stage 15 goods from the
  // distant MainHouse fallback — out of CI budget). "No stones anywhere" is
  // only honest AFTER construction: the boot MainHouse holds 32 Stone and
  // the site's own 6 construction stones are consumed at state 4, so the
  // MainHouse stock is drained first (the real InventoryService.Remove —
  // the same seeded-state family as seedStorage) and the release leg seeds
  // a FRESH storage the fetch leg has never used.
  it('E2E-03: without stocked stones nothing is fetched; seeding storage releases the loop', () => {
    prep();

    cy.window().then((win: any) => {
      win.__cw.helpers.addDwarf(DWARF_CELL.x, DWARF_CELL.y);
    });

    // Arrange — construction goods staged from the flank storages; the
    // site's own 6 construction stones come from the MainHouse fallback.
    seedStorage(BAMBOO_STORAGE_CELL.x, BAMBOO_STORAGE_CELL.y, BAMBOO, 40);
    seedStorage(PLANKS_STORAGE_CELL.x, PLANKS_STORAGE_CELL.y, PLANKS, 40);

    // Act — place a Stoneworks (forced toolbar clicks — see E2E-01).
    cy.get('img[alt="Stoneworks"]').click({ force: true });
    clickCell(PLACEMENT_CELL.x, PLACEMENT_CELL.y);
    cy.get('img[alt="Stoneworks"]').click({ force: true });

    // Bounded window: construction completes; no stone is ever fetched
    // while no building holds stones (and no brick without input).
    cy.window({ timeout: 480000 }).should((win: any) => {
      const placed = entityAtPlacement(win);
      expect(placed.state, 'Stoneworks completed').to.eq(4);
      const service = win.__cw.services.InventoryService.Instance;
      expect(service.Count(placed, STONE), 'no stones fetched without stock').to.eq(0);
      expect(service.Count(placed, BRICK), 'no bricks without input').to.eq(0);
    });

    // Drain the boot MainHouse stone stock through the real InventoryService
    // — now "no stones stocked anywhere" is genuinely true (the Stoneworks
    // construction stones were consumed at completion).
    cy.window().then((win: any) => {
      const service = win.__cw.services.InventoryService.Instance;
      const mainHouse = win.__cw.services.EntityService.Instance.buildings.find(
        (b: any) => b.name === 'MainHouse'
      );
      expect(service.Count(mainHouse, STONE), 'MainHouse construction stones still stocked').to.be.greaterThan(0);
      service.Remove(mainHouse, STONE, service.Count(mainHouse, STONE));
    });

    cy.wait(3000);
    cy.window().should((win: any) => {
      const placed = entityAtPlacement(win);
      const service = win.__cw.services.InventoryService.Instance;
      expect(service.Count(placed, STONE), 'still zero across the sampling window').to.eq(0);
    });

    // Wait-release: seed the stones into a fresh storage; the fetch leg
    // fills the input slots (storage-mediated — the Q1 flow).
    seedStorage(RELEASE_STORAGE_CELL.x, RELEASE_STORAGE_CELL.y, STONE, 40);

    cy.window({ timeout: 480000 }).should((win: any) => {
      const placed = entityAtPlacement(win);
      expect(win.__cw.services.InventoryService.Instance.Count(placed, STONE), 'stones fetched after stock landed').to.be.greaterThan(0);
    });
  });
});
