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

// CAV-034 E2E — TC-E5: ON resumes (AC4) — the freed slot re-opens, the idle
// worker is re-assigned, and production passes the frozen stock (kept progress
// turns into new planks; nothing was duplicated or lost).
// Standalone spec file; service-seam input + sim pump per the family
// helpers' header.
describe('CAV-034 operational toggle (TC-E1..E5, E7)', () => {
  it('E5: toggle back On - the freed slot re-opens and production resumes', () => {
    prep();
    seedStorage(STORAGE_CELL.x, STORAGE_CELL.y, LOG, 40);
    cy.window().then((win: any) => {
      win.__cw.helpers.addDwarf(DWARF_CELL.x, DWARF_CELL.y);
    });
    placeWoodworks();
    pumpToProductionStarted();

    // Select the site — the toggle lives in the panel (mounted by selection).
    selectWorkingRow();

    // Off first (the precondition state), through the same release arc as E4.
    cy.get('[data-testid="operational-row"] input[value="off"]').click();
    pumpUntil('worker released while Off', 3000, (win: any) => productionJobOf(win).dwarfs.length === 0);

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
    pumpUntil('production resumed past the frozen stock', 4000, (win: any) =>
      productionJobOf(win).dwarfs.length === 1 && planksIn(win, placedEntity(win)) > frozenCount);
    cy.window().then((win: any) => {
      expect(productionJobOf(win).dwarfs, 'worker re-assigned after On').to.have.length(1);
      expect(planksIn(win, placedEntity(win)), 'production resumed past the frozen stock').to.be.greaterThan(frozenCount);
    });
  });
});
