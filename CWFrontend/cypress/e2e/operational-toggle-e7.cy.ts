import {
  LOG,
  PLACEMENT_CELL,
  STORAGE_CELL,
  prep,
  seedStorage,
} from './operational-toggle-helpers';

// CAV-034 E2E — TC-E7 (family space): the inert mine toggles; the storage
// never shows the row (AC6 negative space on the real DOM).
// Standalone spec file so the compose per-spec loop boots a FRESH Electron for
// this test (see operational-toggle-helpers.ts for the run-long degradation
// analysis; the per-test split is that remedy one level finer).
//
// INPUT PATH (2027-01-01): placement and selection go through the app's own
// service seams on the __cw hook instead of canvas mouse events —
//   arm     : the real DOM toolbar click (React onClick)
//   place   : PlacementService.TryBuild (the exact function Mouse.Click
//             routes to; the factory → prerequisites → TryAddBuilding chain
//             is production code — only the mouse→cell routing is bypassed,
//             which is CAV-002/CAV-021 coverage, not this story's)
//   select  : InteractionService.Select (synchronous notify → panel mounts)
// Rationale: under the software-GL workaround this host's Electron sessions
// crash mid-test ("GPU process exited ... exit_code=512"), and a crashed
// session's RAF loop stops consuming hovers — canvas clicks then hang the
// tick-consumed-hover gate forever (observed 4x on 2027-01-01, 03:27–03:56).
// Every assertion below is unchanged in meaning: family visibility (inert
// mine YES, storage NO), default On, toggle persistence.
describe('CAV-034 operational toggle (TC-E1..E5, E7)', () => {
  it('E7: a GoldMine shows the Working row (inert but toggleable); a storage house never does', () => {
    prep();

    // The storage negative space first: seed one, select it — no Working row.
    cy.window().then((win: any) => {
      win.__cw.helpers.seedStorage(STORAGE_CELL.x, STORAGE_CELL.y, LOG, 5);
      const storage = win.__cw.services.EntityService.Instance.GetEntityAtPosition({ x: STORAGE_CELL.x, y: STORAGE_CELL.y, z: 0 });
      expect(storage, 'storage seeded on the proven cell').to.not.be.null;
      win.__cw.services.InteractionService.Instance.Select(storage);
    });
    cy.window({ timeout: 60000 }).should((win: any) => {
      const panel = win.document.querySelector('[data-testid="selection-panel"]');
      expect(panel.getAttribute('data-entity-view')).to.eq('building');
      expect(panel.querySelector('[data-testid="operational-row"]'), 'no Working row on a storage').to.be.null;
    });

    // Arm the mine tool through the REAL toolbar (DOM click — works even in
    // degraded sessions), then place through the production TryBuild chain.
    cy.get('img[alt="Gold Mine"]').click();
    cy.window().should((win: any) => {
      expect(win.__cw.services.PlacementService.Instance.placementPreview.buildingId, 'mine tool armed').to.be.greaterThan(0);
    });
    cy.window().then((win: any) => {
      // TryBuild clones the position (BuildingFactory.Build), so hand it a
      // real THREE.Vector3 — cloned from the preview's own position and
      // pointed at the proven cell (plain {x,y,z} objects are only good for
      // read-only lookups like GetEntityAtPosition).
      const position = win.__cw.services.PlacementService.Instance.placementPreview.position.clone();
      position.set(PLACEMENT_CELL.x, PLACEMENT_CELL.y, 0);
      win.__cw.services.PlacementService.Instance.TryBuild(position);
      // Disarm (the toolbar's second click toggles the tool off).
      win.__cw.services.PlacementService.Instance.PlaceBuilding(
        win.__cw.services.PlacementService.Instance.placementPreview.buildingId,
      );
    });
    cy.window({ timeout: 60000 }).should((win: any) => {
      const placed = win.__cw.services.EntityService.Instance.GetEntityAtPosition({ x: PLACEMENT_CELL.x, y: PLACEMENT_CELL.y, z: 0 });
      expect(placed, 'Goldmine placed on the proven cell').to.not.be.null;
    });

    // Select the inert mine (row visible even under construction — UD2: no
    // build-state filter) through the selection service (synchronous notify).
    cy.window().then((win: any) => {
      const placed = win.__cw.services.EntityService.Instance.GetEntityAtPosition({ x: PLACEMENT_CELL.x, y: PLACEMENT_CELL.y, z: 0 });
      win.__cw.services.InteractionService.Instance.Select(placed);
    });
    cy.window({ timeout: 60000 }).should((win: any) => {
      const panel = win.document.querySelector('[data-testid="selection-panel"]');
      expect(panel.getAttribute('data-entity-view')).to.eq('building');
      const row = panel.querySelector('[data-testid="operational-row"]');
      expect(row, 'inert mine shows the Working row').to.not.be.null;
      expect(row.getAttribute('data-operational')).to.eq('on');
    });

    // Toggle it — persists the flag, no world change (D6).
    cy.get('[data-testid="operational-row"] input[value="off"]').click();
    cy.window({ timeout: 60000 }).should((win: any) => {
      const placed = win.__cw.services.EntityService.Instance.GetEntityAtPosition({ x: PLACEMENT_CELL.x, y: PLACEMENT_CELL.y, z: 0 });
      expect(placed.isOperational).to.eq(false);
      const jobs = win.__cw.services.JobService.Instance.jobs as any[];
      expect(jobs.filter((job: any) => job.constructor.name === 'ProductionJob')).to.have.length(0);
    });
  });
});
