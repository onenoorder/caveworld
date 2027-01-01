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
  seedStorage,
  selectWorkingRow,
} from './operational-toggle-helpers';

// CAV-034 E2E — TC-E2 + TC-E3: OFF blocks assignment and freezes production —
// the no-worker flavor (AC2/AC3). Toggling Off during construction is
// race-free: the gate is structural (CanAssign false from the toggle onward),
// so the job that registers at completion can never dispatch.
// Standalone spec file; service-seam input + sim pump per the family
// helpers' header.
describe('CAV-034 operational toggle (TC-E1..E5, E7)', () => {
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
    // nothing is produced. Pump through the whole goods→scaffold→build arc
    // (plus many dispatch opportunities the gate must refuse).
    pumpUntil('construction completed while Off', 8000, (win: any) => placedEntity(win).state === 4);
    cy.window().should((win: any) => {
      const placed = placedEntity(win);
      expect(placed.state, 'construction completed (not gated)').to.eq(4);

      const job = productionJobOf(win);
      expect(job, 'the permanent job stays queued').to.not.be.undefined;
      expect(job.dwarfs, 'no worker assigned while Off').to.have.length(0);
      expect(planksIn(win, placed), 'nothing produced while Off').to.eq(0);
      expect(win.__cw.services.EntityService.Instance.dwarfs.length, 'a live dwarf is in the world').to.eq(1);
    });
  });
});
