import {
  DWARF_CELL,
  LOG,
  STORAGE_CELL,
  placedEntity,
  planksIn,
  prep,
  placeWoodworks,
  productionJobOf,
  pumpTicks,
  pumpUntil,
  pumpToProductionStarted,
  seedStorage,
  selectWorkingRow,
} from './operational-toggle-helpers';

// CAV-034 E2E — TC-E4: mid-shift OFF — the make-or-break wedge proof (AC5):
// the in-progress step completes, the worker is released at that boundary,
// the slot frees, production freezes with stock held (progress kept).
// Standalone spec file; service-seam input + sim pump per the family
// helpers' header.
describe('CAV-034 operational toggle (TC-E1..E5, E7)', () => {
  it('E4: toggle Off mid-shift - the finishing dwarf is released at the boundary and production freezes', () => {
    prep();
    seedStorage(STORAGE_CELL.x, STORAGE_CELL.y, LOG, 40);
    cy.window().then((win: any) => {
      win.__cw.helpers.addDwarf(DWARF_CELL.x, DWARF_CELL.y);
    });
    placeWoodworks();
    pumpToProductionStarted();

    // Select the site — the toggle lives in the panel (mounted by selection).
    selectWorkingRow();

    // Act — toggle Off under the working dwarf.
    cy.get('[data-testid="operational-row"] input[value="off"]').click();
    cy.window().should((win: any) => {
      expect(placedEntity(win).isOperational).to.eq(false);
    });

    // The finishing dwarf completes its in-progress step and is released at
    // that boundary (release is evaluated lazily at the next goal boundary).
    pumpUntil('worker released at the boundary while Off', 3000, (win: any) => productionJobOf(win).dwarfs.length === 0);

    // Freeze: capture the stock at release, pump three more log cycles —
    // nothing consumed, nothing produced, and no re-assignment while Off.
    // (Commands queue sequentially, so a plain closure var spans the pump.)
    let frozenCount = -1;
    cy.window().then((win: any) => {
      frozenCount = planksIn(win, placedEntity(win));
      expect(frozenCount, 'planks produced up to the boundary').to.be.greaterThan(0);
    });
    pumpTicks(120);
    cy.window().then((win: any) => {
      expect(planksIn(win, placedEntity(win)), 'stock frozen while Off').to.eq(frozenCount);
      expect(productionJobOf(win).dwarfs, 'no re-assignment while Off').to.have.length(0);
    });
  });
});
