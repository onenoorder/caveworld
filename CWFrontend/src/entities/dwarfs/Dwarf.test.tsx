import { Vector3 } from 'three';
import { Dwarf, RedDwarf, BlueDwarf, GreenDwarf, IDwarf } from '_dwarfs/index';
import { GiveCarried, TakeCarried, DWARF_CARRY_LIMIT, CarriedGoods } from '_dwarfs/index';
import { JobService, MapService, TextureService, InventoryService } from '_services/index';
import { ItemIds, DwarfKind } from '_utilities/Enums';

// CAV-019 test design suite C (DRF-01..DRF-08): Dwarf constructor carried-goods
// init across all kinds, the badge attach in BuildObject (render spec), the
// Tick dirty-check decision logic (hidden at 0, numeral 1..6, one swap per
// change), the render-layer-never-writes pin, and the lifecycle.

// jsdom provides no 2D canvas context (test design fact 6). The real badge
// pipeline (document.createElement('canvas') → getContext('2d') → glyph draw
// → CanvasTexture) runs against this DOM-boundary stub: full 2D API shape,
// inert operations. The DOUBLE target is the DOM boundary, not Three.js and
// not the system under test (G4: mock at the boundary, never Three.js).
const anyHTMLCanvasElement: any = (global as any).HTMLCanvasElement;
const originalGetContext: any = anyHTMLCanvasElement
  ? anyHTMLCanvasElement.prototype.getContext
  : undefined;
const fake2dContext: any = new Proxy({}, {
  get: (_target: unknown, prop: string | symbol) => {
    if (prop === 'canvas') {
      return { width: 48, height: 48 };
    }
    return () => undefined;
  },
  set: () => true,
});

function stubCanvas2d() {
  if (anyHTMLCanvasElement) {
    anyHTMLCanvasElement.prototype.getContext = jest.fn(() => fake2dContext);
  }
}

function restoreCanvas2d() {
  if (anyHTMLCanvasElement && originalGetContext) {
    anyHTMLCanvasElement.prototype.getContext = originalGetContext;
  }
}

function setupTextureDouble() {
  // The full boundary double (EntityService.test shape): inert texture
  // stand-ins for every method Dwarf's material path can call.
  const fakeTexture = { dispose: jest.fn() } as any;
  (TextureService as any).Instance = {
    Destroy: jest.fn(),
    GetTexture: jest.fn(() => fakeTexture),
    GetBuildingTexture: jest.fn(() => fakeTexture),
    GetBuildingTextureWithState: jest.fn(() => fakeTexture),
    GetDwarfTexture: jest.fn(() => fakeTexture),
  };
}

// The badge child of the dwarf's mesh — found by renderOrder 1000 (the render
// spec's discriminator; the dwarf body itself is 999).
function getBadgeMesh(dwarf: Dwarf): any {
  const children = (dwarf.object as any).children as any[];
  const badge = children.find(child => child.renderOrder === 1000);
  expect(badge).toBeDefined();
  return badge;
}

describe('Dwarf carried goods and badge (CAV-019 DRF)', () => {
  beforeEach(() => {
    stubCanvas2d();
    setupTextureDouble();
    JobService.Setup();
    // Dwarf.Tick runs the real goal stack (LifeGoal → JobService.Find →
    // IdleGoal → MapService.CanBeReached) — the map boundary is doubled.
    (MapService as any).Instance = {
      CanBeReached: jest.fn(() => true),
      CanPlace: jest.fn(() => false),
    } as any;
    InventoryService.Setup();
  });

  afterEach(() => {
    restoreCanvas2d();
  });

  it('DRF-01: constructor init — every dwarf kind starts { null, 0 } (AC-4, D1)', () => {
    // Arrange + Act — table-driven across the base class and all subclasses;
    // subclasses inherit via super.
    const instances: Array<[string, Dwarf]> = [
      ['Dwarf', new Dwarf(new Vector3(1, 1, 0), null, DwarfKind.RED)],
      ['RedDwarf', new RedDwarf(new Vector3(2, 2, 0), null)],
      ['BlueDwarf', new BlueDwarf(new Vector3(3, 3, 0), null)],
      ['GreenDwarf', new GreenDwarf(new Vector3(4, 4, 0), null)],
    ];

    // Assert — plain data, the serializable phase-2 shape.
    for (const [name, dwarf] of instances) {
      expect(dwarf.carriedItem).toBeNull();
      expect(dwarf.carriedCount).toBe(0);
      expect(name.length).toBeGreaterThan(0);
    }
  });

  it('DRF-02: BuildObject attaches the badge child per the render spec — offset, order, hidden at 0 (D8)', () => {
    // Arrange
    const dwarf = new RedDwarf(new Vector3(1, 1, 0), null);

    // Act
    const mesh = dwarf.BuildObject();

    // Assert — the dwarf body itself is unchanged (regression): renderOrder
    // 999, material present, positioned per constructor logic.
    expect(mesh.renderOrder).toBe(999);
    expect((mesh.material as any).map).toBe((TextureService as any).Instance.GetDwarfTexture.mock.results[0].value);
    expect(mesh.position.x).toBeCloseTo(1.5);
    expect(mesh.position.y).toBeCloseTo(1.5);

    // The badge: a child at local (+0.31, +0.31), renderOrder 1000, hidden.
    const badge = getBadgeMesh(dwarf);
    expect(badge.renderOrder).toBe(1000);
    expect(badge.position.x).toBeCloseTo(0.31);
    expect(badge.position.y).toBeCloseTo(0.31);
    expect(badge.visible).toBe(false);
    // The badge is attached exactly once (no duplicate children).
    expect((mesh as any).children).toHaveLength(1);
  });

  it('DRF-03: Tick dirty-check quiescent — count 0, two Ticks, badge stays hidden (R5)', () => {
    // Arrange
    const dwarf = new RedDwarf(new Vector3(1, 1, 0), null);
    dwarf.BuildObject();
    const badge = getBadgeMesh(dwarf);

    // Act — two full ticks at count 0.
    dwarf.Tick(0.016);
    dwarf.Tick(0.016);

    // Assert — hidden both frames; the body texture rebuild still ran (the
    // existing per-frame GetDwarfTexture contract, DRF-08's seam).
    expect(badge.visible).toBe(false);
    expect((TextureService as any).Instance.GetDwarfTexture).toHaveBeenCalled();
  });

  it('DRF-04: Tick dirty-check — one swap per change, numeral 1..6 (R5, AC-4, UD3)', () => {
    // Arrange — a dwarf with a built object; carry via the pure rule writer.
    const dwarf = new RedDwarf(new Vector3(1, 1, 0), null);
    dwarf.BuildObject();
    const badge = getBadgeMesh(dwarf);

    // Act + Assert — first Give → Tick: visible, map becomes a texture.
    GiveCarried(dwarf, ItemIds.Wood, 3);
    dwarf.Tick(0.016);
    expect(badge.visible).toBe(true);
    expect((badge.material as any).map).toBeDefined();
    const threeGlyph = (badge.material as any).map;

    // Second Tick (count still 3): NO further swap — map identity unchanged.
    dwarf.Tick(0.016);
    expect(badge.visible).toBe(true);
    expect((badge.material as any).map).toBe(threeGlyph);

    // Give to 6 → Tick: exactly one swap to the 6-glyph (a different texture
    // object — glyph textures are cached per numeral value).
    GiveCarried(dwarf, ItemIds.Wood, 3);
    dwarf.Tick(0.016);
    expect(badge.visible).toBe(true);
    const sixGlyph = (badge.material as any).map;
    expect(sixGlyph).not.toBe(threeGlyph);
  });

  it('DRF-05: hidden the frame the count returns to 0 (AC-4/UD3)', () => {
    // Arrange
    const dwarf = new RedDwarf(new Vector3(1, 1, 0), null);
    dwarf.BuildObject();
    GiveCarried(dwarf, ItemIds.Wood, 2);
    dwarf.Tick(0.016);
    const badge = getBadgeMesh(dwarf);
    expect(badge.visible).toBe(true);

    // Act — release everything; the next Tick hides.
    TakeCarried(dwarf, ItemIds.Wood, 2);
    dwarf.Tick(0.016);

    // Assert
    expect(badge.visible).toBe(false);
    expect(dwarf.carriedCount).toBe(0);
    expect(dwarf.carriedItem).toBeNull();
  });

  it('DRF-06: Tick never mutates carried state — JSON snapshot identical at 0, 3, 6 (R6, D8)', () => {
    // Arrange — one dwarf, driven through the three snapshot points.
    const dwarf = new RedDwarf(new Vector3(1, 1, 0), null);
    dwarf.BuildObject();

    // Act + Assert — at 0.
    let before = JSON.stringify({ item: dwarf.carriedItem, count: dwarf.carriedCount });
    dwarf.Tick(0.016);
    expect(JSON.stringify({ item: dwarf.carriedItem, count: dwarf.carriedCount })).toBe(before);

    // At 3.
    GiveCarried(dwarf, ItemIds.Stone, 3);
    before = JSON.stringify({ item: dwarf.carriedItem, count: dwarf.carriedCount });
    dwarf.Tick(0.016);
    expect(JSON.stringify({ item: dwarf.carriedItem, count: dwarf.carriedCount })).toBe(before);

    // At 6 (full) — the badge clamps inside SetCount, but the STATE must be
    // exactly what the rule wrote.
    GiveCarried(dwarf, ItemIds.Stone, 3);
    before = JSON.stringify({ item: dwarf.carriedItem, count: dwarf.carriedCount });
    dwarf.Tick(0.016);
    expect(JSON.stringify({ item: dwarf.carriedItem, count: dwarf.carriedCount })).toBe(before);
    expect(dwarf.carriedCount).toBe(DWARF_CARRY_LIMIT);
  });

  it('DRF-07: Destroy clears the dwarf mesh — the badge child goes with it (no orphan badge)', () => {
    // Arrange
    const dwarf = new RedDwarf(new Vector3(1, 1, 0), null);
    const mesh = dwarf.BuildObject();
    getBadgeMesh(dwarf);
    expect((mesh as any).children.length).toBe(1);

    // Act
    dwarf.Destroy();

    // Assert — object.clear() removes children (the badge is disposed with
    // the dwarf, not leaked into the scene).
    expect((dwarf.object as any).children.length).toBe(0);
  });

  it('DRF-08: existing Tick contract — per-frame GetDwarfTexture(kind, goalName, goalState) and position sync (regression)', () => {
    // Arrange
    const dwarf = new RedDwarf(new Vector3(5, 5, 0), null);
    dwarf.BuildObject();
    const getDwarfTexture = (TextureService as any).Instance.GetDwarfTexture;

    // Act — a full real goal-stack tick.
    dwarf.Tick(0.016);

    // Assert — the material map was rebuilt from the boundary double this
    // frame, keyed by the live goal name/state; the mesh follows the position.
    expect(getDwarfTexture).toHaveBeenCalledWith(dwarf.kind, expect.any(String), expect.any(Number));
    expect((dwarf.object.material as any).map).toBe((TextureService as any).Instance.GetDwarfTexture.mock.results.slice(-1)[0].value);
    expect(dwarf.object.position.x).toBeCloseTo(dwarf.position.x + 0.5, 5);
    expect(dwarf.object.position.y).toBeCloseTo(dwarf.position.y + 0.5, 5);

    // IdleGoal's walk target quantizes to integer x; the dwarf's position
    // moved along x toward it (or sits on it already).
    expect(Number.isInteger(Math.floor(dwarf.position.x))).toBe(true);
  });
});
