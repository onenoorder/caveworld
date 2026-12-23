import { clickCell, seedStorage } from '../support/e2e';

// CAV-017 E2E — building construction prerequisites (test design §7):
//   T-CY-01 (P0): boot gating — small-tier icon met (boot stock), a
//                 Bamboo/Steel-dependent icon unmet
//   T-CY-02 (P0): hover rows — data-met per item, counts visible (AC-1)
//   T-CY-03 (P0): click unmet → nothing arms, no building added (AC-3)
//   T-CY-04 (P0): live enable — seed stock via __cw, icon flips without
//                 reload (AC-4)
//   T-CY-05 (P0): place the enabled building — counts unchanged (AC-5)
//
// Determinism pattern (goods-prep precedent): clear the boot dwarf and park
// the spawner; placement on the proven buildable strip cell (121, 64).
//
// Boot numbers are the real delivered values: WorldRuntime applies the
// MainHouse starting goods (CAV-024: Bamboo 128, Stone 22, Wood 6) and the
// gate reads ConstructionGoodsConfig (CAV-023). At boot, therefore:
//   - TinyHouse (2x2, small: Bamboo 8 / Stone 4)          → met
//   - MediumHouse (2x3, bigger: Bamboo 12/Stone 6/Wood 6) → met (Wood EXACTLY
//     6 — the boundary counts as met, the AreGoodsStaged comparator)
//   - HugeHouse (5x4, biggest: + Steel 10)                → unmet (Steel 0)
//   - Bamboo/Tree (plants, [])                            → free
const DWARF_CELL = { x: 132, y: 64 };
const PLACEMENT_CELL = { x: 121, y: 64 };
const STORAGE_CELL = { x: 126, y: 64 };
const WOOD = 0;   // ItemIds.Wood  (the enum is not on the __cw hook)
const STEEL = 2;  // ItemIds.Steel
const BAMBOO = 9; // ItemIds.Bamboo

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

// Gated icons sit in a wrapper span (data-gate-state on it); plants are bare
// imgs carrying the testid themselves — both shapes resolve to the element
// that owns data-gate-state.
function gateIcon(win: any, alt: string): any {
  const nested = win.document.querySelector(`[data-testid="menu-icon"] img[alt="${alt}"]`);
  const direct = win.document.querySelector(`[data-testid="menu-icon"][alt="${alt}"]`);
  const el = nested || direct;
  return el ? (el.closest('[data-testid="menu-icon"]') || el) : null;
}

function gateState(win: any, alt: string): string | null {
  const icon = gateIcon(win, alt);
  return icon === null ? null : icon.getAttribute('data-gate-state');
}

function waitForIcon(alt: string): void {
  cy.window().should((win: any) => {
    expect(gateIcon(win, alt), `menu icon ${alt} rendered`).to.not.be.null;
  });
}

describe('CAV-017 building construction prerequisites', () => {
  // T-CY-01 (P0, AC-3 boot reality): the gate opens for exactly the types the
  // boot stock covers, and stays closed for the rest.
  it('T-CY-01: boot gating — small-tier met from boot stock; steel-dependent icons unmet; plants free', () => {
    prep();

    waitForIcon('TinyHouse');
    cy.window().should((win: any) => {
      expect(gateState(win, 'TinyHouse'), 'TinyHouse gate').to.eq('met');
      expect(gateState(win, 'MediumHouse'), 'MediumHouse gate (Wood exactly 6 boundary)').to.eq('met');
      expect(gateState(win, 'HugeHouse'), 'HugeHouse gate (no Steel)').to.eq('unmet');
      expect(gateState(win, 'Bamboo'), 'Bamboo plant gate').to.eq('free');
    });
  });

  // T-CY-02 (P0, AC-1): hovering an unmet icon opens the popover with the
  // per-item rows, counts, and met flags.
  it('T-CY-02: hovering an unmet icon shows the requirement rows with counts and met flags', () => {
    prep();

    waitForIcon('HugeHouse');
    cy.get('img[alt="HugeHouse"]').trigger('mouseover');

    cy.window().should((win: any) => {
      const popover = win.document.querySelector('.prereq-popover');
      expect(popover, 'popover open').to.not.be.null;
      expect(popover.textContent).to.contain('HugeHouse');
      const steelRow = popover.querySelector('[data-item-id="Steel"]');
      expect(steelRow, 'Steel row present').to.not.be.null;
      expect(steelRow.getAttribute('data-met')).to.eq('false');
      expect(steelRow.querySelector('[data-have]').getAttribute('data-have')).to.eq('0');
      expect(steelRow.querySelector('[data-required]').getAttribute('data-required')).to.eq('10');
      const bambooRow = popover.querySelector('[data-item-id="Bamboo"]');
      expect(bambooRow.getAttribute('data-met')).to.eq('true');
    });
  });

  // T-CY-03 (P0, AC-3): clicking an unmet icon must not arm the preview and
  // must not place anything — no building appears anywhere. (The met-path
  // counterpart is T-CY-05: met clicks arm and place.)
  it('T-CY-03: clicking an unmet icon arms nothing and adds no building', () => {
    prep();

    waitForIcon('HugeHouse');
    cy.get('img[alt="HugeHouse"]').click();

    cy.window().should((win: any) => {
      const placement = win.__cw.services.PlacementService.Instance;
      expect(placement.placementPreview.buildingId, 'no preview armed').to.eq(0);
      expect(placement.IsArmed(), 'tool disarmed').to.eq(false);
      const buildings = win.__cw.services.EntityService.Instance.buildings;
      const houses = buildings.filter((b: any) => b.name === 'HugeHouse');
      expect(houses, 'no HugeHouse registered').to.have.length(0);
    });
  });

  // T-CY-04 (P0, AC-4): seeding the missing stock flips the icon unmet → met
  // without a reload — the live poll within its retry budget. HugeHouse is
  // 'biggest' tier (Bamboo 30, Stone 10, Wood 10, Steel 10): at boot Wood is
  // 6 and Steel 0, so BOTH missing goods are seeded on the built MainHouse
  // through the real write API.
  it('T-CY-04: seeding the missing stock live-enables the steel-dependent icon without reload', () => {
    prep();

    waitForIcon('HugeHouse');
    cy.window().should((win: any) => {
      expect(gateState(win, 'HugeHouse')).to.eq('unmet');
    });

    cy.window().then((win: any) => {
      const mainHouse = win.__cw.services.EntityService.Instance.buildings
        .find((b: any) => b.name === 'MainHouse');
      expect(mainHouse, 'MainHouse present').to.not.be.undefined;
      win.__cw.services.InventoryService.Instance.Add(mainHouse, WOOD, 4);  // 6 → 10
      win.__cw.services.InventoryService.Instance.Add(mainHouse, STEEL, 10); // 0 → 10
    });

    // The flip lands on the next 100ms poll; the should() retry budget
    // dwarfs the cadence.
    cy.window().should((win: any) => {
      expect(gateState(win, 'HugeHouse')).to.eq('met');
    });
  });

  // T-CY-05 (P0, AC-5): placing a gated building consumes nothing — the gate
  // is read-only; stock totals before and after placement are identical.
  it('T-CY-05: placing an enabled building changes no inventory counts (AC-5)', () => {
    prep();

    // Plenty of headroom so the gate stays met through the placement.
    seedStorage(STORAGE_CELL.x, STORAGE_CELL.y, BAMBOO, 40);

    waitForIcon('TinyHouse');
    cy.window().should((win: any) => {
      expect(gateState(win, 'TinyHouse'), 'TinyHouse gate met before placement').to.eq('met');
    });

    // Capture the world totals before placement (every building, all slots).
    let before: any = null;
    cy.window().then((win: any) => {
      const inv = win.__cw.services.InventoryService.Instance;
      before = win.__cw.services.EntityService.Instance.buildings
        .map((b: any) => ({ name: b.name, state: b.state, stock: inv.GetBuildingStock(b).map((s: any) => s.count) }));
    });

    // Place the TinyHouse through the real UI path: icon click arms, canvas
    // click places, icon click disarms.
    cy.get('img[alt="TinyHouse"]').click();
    clickCell(PLACEMENT_CELL.x, PLACEMENT_CELL.y);
    cy.get('img[alt="TinyHouse"]').click(); // disarm

    cy.window().should((win: any) => {
      // The site registered, still under construction (goods staging is
      // CAV-023's flow; the dwarf was cleared so nothing hauls here).
      const placed = win.__cw.services.EntityService.Instance.GetEntityAtPosition({ x: PLACEMENT_CELL.x, y: PLACEMENT_CELL.y, z: 0 });
      expect(placed, 'TinyHouse placed').to.not.be.null;
      expect(placed.name).to.eq('TinyHouse');

      // AC-5: every pre-existing building's stock is untouched by placement.
      const inv = win.__cw.services.InventoryService.Instance;
      const before2 = before as any;
      const buildings = win.__cw.services.EntityService.Instance.buildings
        .filter((b: any) => b.name !== 'TinyHouse' || b !== placed);
      const after = buildings
        .map((b: any) => ({ name: b.name, state: b.state, stock: inv.GetBuildingStock(b).map((s: any) => s.count) }));
      expect(after.length, 'same pre-existing building count').to.eq(before2.length);
      for (let i = 0; i < before2.length; i++) {
        expect(after[i].name).to.eq(before2[i].name);
        expect(after[i].stock, `stock unchanged for ${before2[i].name}`).to.deep.eq(before2[i].stock);
      }
    });
  });

  // T-CY-06 (P1, R6): plants arm and place exactly as today — the zero-
  // requirement path is untouched by the gate.
  it('T-CY-06: a plant icon arms and places as today (zero-requirement regression)', () => {
    prep();

    waitForIcon('Bamboo');
    cy.get('img[alt="Bamboo"]').click();
    clickCell(PLACEMENT_CELL.x, PLACEMENT_CELL.y);
    cy.get('img[alt="Bamboo"]').click(); // disarm

    cy.window().should((win: any) => {
      const placed = win.__cw.services.EntityService.Instance.GetEntityAtPosition({ x: PLACEMENT_CELL.x, y: PLACEMENT_CELL.y, z: 0 });
      expect(placed, 'Bamboo placed').to.not.be.null;
      expect(placed.name).to.eq('Bamboo');
    });
  });

  // T-CY-07 (P1, R6): the dig tool path is unaffected by the gate — the job
  // tool arms and toggles off exactly as before (the job-strip icons are not
  // gated icons; no building gate is consultable from a job arming).
  it('T-CY-07: the dig tool path is unaffected by the gate', () => {
    prep();

    cy.get('img[alt="Dig"]').click();

    cy.window().should((win: any) => {
      const placement = win.__cw.services.PlacementService.Instance;
      expect(placement.IsArmed(), 'dig tool armed').to.eq(true);
      expect(placement.placementPreview.jobId, 'dig job armed').to.eq(1);
      expect(placement.placementPreview.buildingId, 'no building preview').to.eq(0);
    });

    cy.get('img[alt="Dig"]').click();

    cy.window().should((win: any) => {
      expect(win.__cw.services.PlacementService.Instance.IsArmed(), 'dig tool toggles off').to.eq(false);
    });
  });
});
