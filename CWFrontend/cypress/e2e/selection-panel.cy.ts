import { clickCell, hoverCell, entityAt } from '../support/e2e';

// CAV-021 E2E — the selection-panel flow (test design §4-J):
//   select building → panel rows (AC1/AC2) → select dwarf → panel swap (AC3/AC4)
//   → Esc / empty-ground deselect (AC4) → armed-click placement regression (AC5).
//
// Determinism pattern proven in hover-footprint.cy.ts: clear every dwarf and
// park the spawner so the seeded dwarf cannot wander; clickCell's mousemove
// keeps the game's selectedCell current for the click handler.
const HOUSE_X = 117;
const HOUSE_Y = 64;
// On-screen empty ground clear of the house footprint (117..120 x 64..66).
const EMPTY_CELL = { x: HOUSE_X + 5, y: HOUSE_Y + 5 };
const DWARF_CELL = { x: HOUSE_X + 10, y: HOUSE_Y };
// The boot map is unbuildable except the strips WorldRuntime frees around the
// MainHouse (map centre 117,64): -12 strip x 105..108 y 64..67, footprint
// strip x 114..123 y 64..66, x 123..125 y 64, x 126..133 y 64..65. CanPlace
// also rejects any footprint whose y-1 row is workable, so a 2-tall house can
// only start ON row 64 (y-1 = 63 is never freed). (121, 64) is inside the
// footprint strip: buildable+workable, clear of the house cells (117..120),
// with workable[121..122][63] === false → the armed click places.
const PLACEMENT_CELL = { x: 121, y: 64 };

// Clear the boot-spawned dwarf + park the spawner (hover-footprint precedent).
function clearDwarfs(win: any) {
  const service = win.__cw.services.EntityService.Instance;
  service.dwarfs.forEach((d: any) => win.__cw.world.scene.remove(d.object));
  service.dwarfs = [];
  win.__cw.world.spawnService.status = -1000000;
}

// Seed a dwarf with carried goods through the real CAV-019 write API.
function seedCarryingDwarf(x: number, y: number, count: number) {
  let dwarf: any = null;
  cy.window().then((win: any) => {
    clearDwarfs(win);
    dwarf = win.__cw.helpers.addDwarf(x, y);
    win.__cw.services.InventoryService.Instance.Give(dwarf, 1 /* ItemIds.Stone */, count);
  });
  return () => dwarf;
}

// IT-10 / E2E-01: boot state has no panel (hidden = absence).
describe('E2E-01: the app boots without a selection panel', () => {
  it('renders no selection panel before any click', () => {
    cy.visit('/');

    cy.window().should((win: any) => {
      expect(win.__cw.services.InteractionService).to.exist;
      expect(win.document.querySelector('[data-testid="selection-panel"]')).to.be.null;
    });
  });
});

// IT-11 / E2E-02 + E2E-08: building selection — rows, statuses, reticle state.
describe('E2E-02: clicking the MainHouse opens the building inventory panel', () => {
  it('shows one row per slot with type, count/64 and status', () => {
    cy.visit('/');
    cy.window().then((win: any) => clearDwarfs(win));

    clickCell(HOUSE_X, HOUSE_Y);

    cy.window().should((win: any) => {
      const panel = win.document.querySelector('[data-testid="selection-panel"]');
      expect(panel, 'panel mounted').to.not.be.null;
      expect(panel.getAttribute('data-entity-view')).to.eq('building');
      expect(panel.getAttribute('aria-label')).to.eq('Selected building inventory');

      // AC1: 10 slot rows (MainHouse slot config) + the status row.
      const rows = panel.querySelectorAll('[data-slot-index]');
      expect(rows.length, 'one row per slot').to.eq(10);

      // CAV-024 starter stock: two full Bamboo stacks, Stone 22, Wood 6.
      expect(rows[0].textContent).to.contain('Bamboo');
      expect(rows[0].textContent).to.contain('64/64');
      expect(rows[0].getAttribute('data-slot-status')).to.eq('full');
      expect(rows[1].textContent).to.contain('Bamboo');
      expect(rows[1].textContent).to.contain('64/64');
      expect(rows[1].getAttribute('data-slot-status')).to.eq('full');
      expect(rows[2].textContent).to.contain('Stone');
      expect(rows[2].textContent).to.contain('22/64');
      expect(rows[3].textContent).to.contain('Wood');
      expect(rows[3].textContent).to.contain('6/64');
      expect(rows[9].textContent).to.contain('0/64');
      expect(rows[9].getAttribute('data-slot-status')).to.eq('empty');

      // Status row: the boot house is born built.
      expect(panel.querySelector('[data-building-state]').textContent).to.contain('Built');

      // E2E-08: the reticle contract is state, not pixels — the service owns
      // the selection and matches the boot house.
      expect(win.__cw.services.InteractionService.Instance.selectedEntity).to.eq(win.__cw.world.runtime.mainHouse);
    });
  });
});

// IT-12 / E2E-03: dwarf selection swaps the panel with no stale rows.
describe('E2E-03: clicking a dwarf swaps the panel to the carried view', () => {
  it('shows the dwarf header and carried goods, with zero building rows left', () => {
    cy.visit('/');
    const getDwarf = seedCarryingDwarf(DWARF_CELL.x, DWARF_CELL.y, 3);

    // Select the house first so the swap is real (building → dwarf).
    clickCell(HOUSE_X, HOUSE_Y);
    cy.window().should((win: any) => {
      expect(win.document.querySelector('[data-testid="selection-panel"]').getAttribute('data-entity-view')).to.eq('building');
    });

    clickCell(DWARF_CELL.x, DWARF_CELL.y);

    cy.window().should((win: any) => {
      const dwarf = getDwarf();
      expect(dwarf, 'seeded dwarf present').to.not.be.null;

      const panel = win.document.querySelector('[data-testid="selection-panel"]');
      expect(panel, 'panel still mounted').to.not.be.null;
      expect(panel.getAttribute('data-entity-view')).to.eq('dwarf');
      expect(panel.textContent).to.contain('Red Dwarf #1');

      // AC3: carried goods in the CAV-019 row format.
      expect(panel.querySelector('[data-carried]').textContent).to.contain('3 × Stone');

      // R2: zero stale building rows after the swap.
      expect(panel.querySelectorAll('[data-slot-index]').length).to.eq(0);
    });
  });
});

// IT-13 / E2E-04 + E2E-05: the two deselect paths hide the panel.
describe('E2E-04/05: Esc and empty-ground clicks deselect and hide the panel', () => {
  it('hides the panel on Esc', () => {
    cy.visit('/');
    cy.window().then((win: any) => clearDwarfs(win));

    clickCell(HOUSE_X, HOUSE_Y);
    cy.window().should((win: any) => {
      expect(win.document.querySelector('[data-testid="selection-panel"]')).to.not.be.null;
    });

    cy.get('body').type('{esc}');

    cy.window().should((win: any) => {
      expect(win.document.querySelector('[data-testid="selection-panel"]')).to.be.null;
      expect(win.__cw.services.InteractionService.Instance.selectedEntity).to.be.null;
    });
  });

  it('hides the panel when clicking empty ground', () => {
    cy.visit('/');
    cy.window().then((win: any) => clearDwarfs(win));

    clickCell(HOUSE_X, HOUSE_Y);
    cy.window().should((win: any) => {
      expect(win.document.querySelector('[data-testid="selection-panel"]')).to.not.be.null;
    });

    clickCell(EMPTY_CELL.x, EMPTY_CELL.y);

    cy.window().should((win: any) => {
      expect(win.document.querySelector('[data-testid="selection-panel"]')).to.be.null;
    });
  });
});

// IT-14 / E2E-06 + E2E-07: placement wins while armed; panel untouched.
describe('E2E-06: an armed toolbar click places without touching the selection', () => {
  it('places a building while a selection is open and the panel stays', () => {
    cy.visit('/');
    cy.window().then((win: any) => clearDwarfs(win));

    // Select the house: panel open.
    clickCell(HOUSE_X, HOUSE_Y);
    cy.window().should((win: any) => {
      expect(win.document.querySelector('[data-testid="selection-panel"]')).to.not.be.null;
    });

    // Arm the TinyHouse tool through the toolbar.
    cy.get('img[alt="TinyHouse"]').click();
    cy.window().should((win: any) => {
      expect(win.__cw.services.PlacementService.Instance.IsArmed()).to.be.true;
    });

    // Precondition gate: the placement cell must host a 2x2 TinyHouse —
    // granular grid facts so a divergence pinpoints itself.
    cy.window().should((win: any) => {
      const map = win.__cw.services.MapService.Instance;
      const px = PLACEMENT_CELL.x;
      const py = PLACEMENT_CELL.y;
      expect(map.buildable[px][py], `buildable[${px}][${py}]`).to.eq(true);
      expect(map.buildable[px + 1][py], `buildable[${px + 1}][${py}]`).to.eq(true);
      expect(map.buildable[px][py + 1], `buildable[${px}][${py + 1}]`).to.eq(true);
      expect(map.buildable[px + 1][py + 1], `buildable[${px + 1}][${py + 1}]`).to.eq(true);
      expect(map.workable[px][py - 1], `workable[${px}][${py - 1}] must be false`).to.eq(false);
      expect(map.workable[px + 1][py - 1], `workable[${px + 1}][${py - 1}] must be false`).to.eq(false);
      expect(map.CanPlace({ x: px, y: py, z: 0 }, 2, 2), 'CanPlace at the placement cell').to.eq(true);
    });

    // AC5: the armed click places — and never changes the selection. The
    // cell is inside a boot-freed buildable strip (see PLACEMENT_CELL), and
    // the scroll-proof clickCell helper guarantees the click lands on the
    // projected cell even after the toolbar auto-scroll.
    clickCell(PLACEMENT_CELL.x, PLACEMENT_CELL.y);

    cy.window().should((win: any) => {
      const interaction = win.__cw.services.InteractionService.Instance;
      expect(interaction.selectedEntity).to.eq(win.__cw.world.runtime.mainHouse);
      const panel = win.document.querySelector('[data-testid="selection-panel"]');
      expect(panel).to.not.be.null;
      expect(panel.getAttribute('data-entity-view')).to.eq('building');

      // The placed TinyHouse exists, unbuilt, at the click cell.
      const placed = win.__cw.services.EntityService.Instance.GetEntityAtPosition({ x: PLACEMENT_CELL.x, y: PLACEMENT_CELL.y, z: 0 });
      expect(placed, 'TinyHouse registered at the clicked cell').to.not.be.null;
      expect(placed.name).to.eq('TinyHouse');
      expect(placed.state).to.be.lessThan(4);
    });

    // E2E-07: disarm (toggle the icon off), then click the new building —
    // the unbuilt panel: Under construction + all-empty slots.
    cy.get('img[alt="TinyHouse"]').click();
    cy.window().should((win: any) => {
      expect(win.__cw.services.PlacementService.Instance.IsArmed()).to.be.false;
    });

    clickCell(PLACEMENT_CELL.x, PLACEMENT_CELL.y);

    cy.window().should((win: any) => {
      const panel = win.document.querySelector('[data-testid="selection-panel"]');
      expect(panel, 'panel now shows the TinyHouse').to.not.be.null;
      expect(panel.textContent).to.contain('TinyHouse');
      expect(panel.querySelector('[data-building-state]').getAttribute('data-building-state')).to.eq('under-construction');
      expect(panel.querySelector('[data-building-state]').textContent).to.contain('Under construction');

      const rows = panel.querySelectorAll('[data-slot-index]');
      expect(rows.length).to.eq(2); // TinyHouse slot config
      for (let i = 0; i < rows.length; i++) {
        expect(rows[i].getAttribute('data-slot-status')).to.eq('empty');
        expect(rows[i].textContent).to.contain('0/64');
      }
    });
  });
});

// E2E-09 sanity within this spec file: hover behaviours are untouched by the
// routing change (the full regression lives in the three hover-*.cy.ts specs
// of the same Docker run).
describe('E2E-09: plain hover still highlights without selecting', () => {
  it('does not open the panel on a pure mousemove', () => {
    cy.visit('/');
    cy.window().then((win: any) => clearDwarfs(win));

    hoverCell(HOUSE_X, HOUSE_Y);

    cy.window().should((win: any) => {
      expect(win.__cw.world.hoveredEntity).to.eq(win.__cw.world.runtime.mainHouse);
      expect(win.document.querySelector('[data-testid="selection-panel"]')).to.be.null;
    });
  });
});
