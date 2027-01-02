// CAV-002 hover-highlight spec support.
//
// The game renders into an opaque WebGL canvas — mesh/material state is not in
// the DOM. All assertions go through the app-bundle debug hook (`window.__cw`)
// exposed by World's constructor; a spec-side import of game modules would
// create a second module graph with its own (unset) service singletons.

// CAV-034 (test-stack fix, 2026-12-31): the app installs `window.__cw` only
// AFTER the async texture preload resolves (GameComponent.startGame →
// `new World()`), while `cy.visit` resolves on the document load event —
// every spec that read the hook straight after a visit raced the boot and
// failed under CPU pressure (the 2026-12-30 container run: 40/40 tests with
// `Cannot read properties of undefined (reading 'services')`, all ten specs,
// including the three landed before this story; the same run uncapped boots
// in seconds). Overriding `visit` HERE makes the wait deterministic for
// every spec — existing and future — without touching them: after the page
// loads, poll until the hook exists (retried up to the page-load budget).
Cypress.Commands.overwrite('visit', (originalFn: any, url: any, options?: any) => {
  return originalFn(url, options).then(() => {
    cy.window({ timeout: 180000 }).should((win: any) => {
      expect(win.__cw, 'game booted (window.__cw installed)').to.not.be.undefined;
    });
  });
});

// CAV-034 (2027-01-01): under the software-GL workaround this host's Electron
// GPU process can crash mid-test (`GPU process exited ... exit_code=512`, the
// documented compose-file failure). The lost WebGL context then makes the
// APP's renderer throw an uncaught `Failed to execute 'shaderSource' on
// 'WebGL2RenderingContext': parameter 1 is not of type 'WebGLShader'` on the
// next mesh it compiles (Three.js program acquisition). That exception is
// render-path fallout of the environment — the simulation services and the
// DOM (what these specs assert) keep working — but Cypress fails the test on
// ANY uncaught app exception. Let exactly this context-loss class through
// unhandled; every other uncaught exception stays fatal.
Cypress.on('uncaught:exception', (err: Error) => {
  if (err.message.includes('WebGLShader') || err.message.includes('WebGL context')) {
    return false;
  }
  return true;
});

// Resolve the projected screen position of a grid cell centre through the live
// camera (the world itself is never mutated by the specs).
export function cellScreenPosition(x: number, y: number): Cypress.Chainable<{ x: number; y: number }> {
  return cy
    .window()
    .then((win: any) => {
      const pos = win.__cw.helpers.worldToScreen(x, y);
      return { x: pos.x, y: pos.y };
    });
}

// Fire a mouse event at a grid cell centre. cellScreenPosition yields PAGE
// coordinates, but Cypress .trigger positions are element-relative (client =
// rect.top-left + x,y) and the page may be scrolled by an earlier command
// (e.g. a toolbar click scrolls the icon into view), so the page coordinates
// are converted with a FRESH element rect at trigger time — scroll-proof
// regardless of what ran before.
function triggerAtCell(event: string, x: number, y: number): void {
  cy.document().then((doc: any) => {
    const container = doc.querySelector('div[style*="width: 80%"]') as HTMLElement | null;
    expect(container, 'game container present').to.not.be.null;
  });
  cellScreenPosition(x, y).then(({ x: px, y: py }) => {
    cy.get('div[style*="width: 80%"]').then(($container: any) => {
      // A prior command may have scrolled the page (toolbar clicks scroll the
      // icon into view), pushing the container's center out of the viewport
      // and failing trigger's actionability check. Snap the page back first —
      // the container is anchored at the document top.
      cy.window().then((win: any) => win.scrollTo(0, 0));
      const rect = $container[0].getBoundingClientRect();
      cy.wrap($container).trigger('mousemove', px - rect.left, py - rect.top, { eventConstructor: 'MouseEvent' });
      if (event === 'click') {
                // The game's armed-click handlers read placementPreview.canPlace,
        // which only World.tick refreshes (PlacementService.SetPosition per
        // RAF frame). Under RAF starvation the click would otherwise land on
        // a stale cell/canPlace pair and be silently swallowed. Poll until a
        // tick has consumed THIS hover: the preview's position mirrors
        // selectedCell offset by its own width/2, height/2.
        // 90 s (not the 30 s default): under the software-GL workaround the
        // Electron presenter stalls for tens of seconds (SwiftShader
        // "GPU stall due to ReadPixels" bursts, CAV-034 2027-01-01), and a
        // stalled presenter fires no rAF — the preview freezes at the last
        // consumed cell until the stall clears. Same busy-host budget
        // family as the 300 s pageLoadTimeout.
        cy.window({ timeout: 90000 }).should((win: any) => {
          const preview = win.__cw.services.PlacementService.Instance.placementPreview;
          const cellX = preview.position.x - preview.width / 2;
          const cellY = preview.position.y - preview.height / 2;
          expect(Math.round(cellX), 'a tick consumed the hover (cell x)').to.eq(x);
          expect(Math.round(cellY), 'a tick consumed the hover (cell y)').to.eq(y);
        });
        // With the tick-consumed-hover gate above, the game state is already
        // exactly what the click needs — the DOM actionability check adds a
        // flaky surface (RAF-starved pages can leave the container's center
        // outside the viewport while the input path still works). Force the
        // trigger; the helpers' own assertions remain the source of truth.
        cy.wrap($container).trigger(event, px - rect.left, py - rect.top, { eventConstructor: 'MouseEvent', force: true });
        return;
      }
      cy.wrap($container).trigger(event, px - rect.left, py - rect.top, { eventConstructor: 'MouseEvent' });
    });
  });
}

// Hover a grid cell (mousemove on the game container; the absolutely
// positioned toolbar sits above the world, so events target the container).
export function hoverCell(x: number, y: number): void {
  triggerAtCell('mousemove', x, y);
}

// CAV-021: click a grid cell — mirrors hoverCell (mousemove first so the
// game's selectedCell is current, then the container click that Mouse.Click
// routes: placement while armed, selection otherwise).
export function clickCell(x: number, y: number): void {
  triggerAtCell('mousemove', x, y);
  triggerAtCell('click', x, y);
}

// Move the mouse off the canvas entirely (mouseleave on the game container).
export function leaveCanvas(): void {
  cy.get('div[style*="width: 80%"]').trigger('mouseleave', { eventConstructor: 'MouseEvent' });
}

// The game applies hover state on its next animation frame (updateHover runs in
// tick), so these assertions retry until the frame has processed the input —
// `.should` with a callback re-runs it on Cypress' default command timeout.
export function expectHighlighted(entity: unknown): void {
  cy.window().should((win: any) => {
    const color = (entity as any).object.material.color;
    expect(color.getHex(), 'entity is quarry-blue highlighted').to.eq(0x3a6a8a);
    expect(win.__cw.world.hoveredEntity, 'world tracks the hovered entity').to.eq(entity);
  });
}

export function expectReverted(entity: unknown, originalColor: number): void {
  cy.window().should((win: any) => {
    const color = (entity as any).object.material.color;
    expect(color.getHex(), 'entity reverted to its original color').to.eq(originalColor);
    expect(win.__cw.world.hoveredEntity, 'world no longer tracks an entity').to.be.null;
  });
}

// Fetch an entity straight from the app-bundle EntityService. The lookup only
// reads position.x/y, so a plain object stands in for a THREE.Vector3.
export function entityAt(x: number, y: number): Cypress.Chainable<unknown> {
  return cy.window().then((win: any) => {
    const service = win.__cw.services.EntityService.Instance;
    return service.GetEntityAtPosition({ x, y, z: 0 });
  });
}

// CAV-023 (test design §7): stock seeding + goods-flow assertions through the
// app-bundle hook. `seedStorage` wraps the World helper (a real built
// SmallStorageHouse stocked through the real InventoryService.Add); `getStock`
// reads one item's total across a building; `jobOfKind` finds jobs by type in
// the JobService queue.
export function seedStorage(x: number, y: number, item: number | string, qty: number): Cypress.Chainable<unknown> {
  return cy.window().then((win: any) => win.__cw.helpers.seedStorage(x, y, item, qty));
}

export function getStock(storage: unknown, item: number | string): Cypress.Chainable<number> {
  return cy.window().then((win: any) => {
    const InventoryService = win.__cw.services.InventoryService.Instance;
    // ItemIds 9 = Bamboo (the enum itself is not on the hook).
    const itemKey = typeof item === 'string' ? { Bamboo: 9, Wood: 0, Stone: 1 }[item as string] : item;
    return InventoryService.Count(storage, itemKey);
  });
}

export function jobOfKind(kind: string): Cypress.Chainable<unknown | null> {
  return cy.window().then((win: any) => {
    const jobs = win.__cw.services.JobService.Instance.jobs as any[];
    return jobs.find(job => job.constructor.name === kind) || null;
  });
}
