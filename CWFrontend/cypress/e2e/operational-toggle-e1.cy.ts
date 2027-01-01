import {
  prep,
  placeWoodworks,
  selectWorkingRow,
} from './operational-toggle-helpers';

// CAV-034 E2E — TC-E1: the control exists, default On (AC1).
// Standalone spec file so the compose per-spec loop boots a FRESH Electron for
// this test; service-seam input + sim pump per the family helpers' header.
describe('CAV-034 operational toggle (TC-E1..E5, E7)', () => {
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
});
