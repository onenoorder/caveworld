import { BufferGeometry, CanvasTexture, Material, Mesh, MeshBasicMaterial, NearestFilter, PlaneGeometry } from 'three';
import { DWARF_CARRY_LIMIT } from './CarriedGoods';

// CAV-019 (architecture D8 + render spec): in-scene carried-count badge.
// Assembly only, logic-free by construction — it joins the Jest allow-list
// family (same rule as TextureService: a Three.js/canvas wrapper). The
// DECISION logic (visibility, dirty-check) lives in the coverage-gated
// Dwarf.Tick. Presentation per UX UD1-UD6: top-right child plane,
// PlaneGeometry(0.42, 0.42) world units, local (+0.31, +0.31), renderOrder
// 1000 above the dwarf body's 999, depthTest: false; a single parchment
// numeral 1..6 on a cave-soil plate with a cave-rim border, drawn once per
// value and cached; hidden at 0.
const BADGE_SIZE = 0.42;
const BADGE_OFFSET_X = 0.31;
const BADGE_OFFSET_Y = 0.31;
const BADGE_RENDER_ORDER = 1000;
const GLYPH_CANVAS_SIZE = 48;

// Style-guide chrome register (UX UD4): plate fill, border, numeral color.
const PLATE_FILL = '#3a2510';      // cave-soil
const PLATE_BORDER = '#5b3a1a';    // cave-rim
const GLYPH_COLOR = '#f4e8c8';     // parchment

const glyphCache: Map<number, CanvasTexture> = new Map();

// Numeral glyph textures are drawn once per value 1..DWARF_CARRY_LIMIT and
// reused across every dwarf — the badge swaps the material's map; it never
// re-draws per frame (architecture R2).
function GetGlyphTexture(count: number): CanvasTexture {
  let texture = glyphCache.get(count);
  if (!texture) {
    const canvas = document.createElement('canvas');
    canvas.width = GLYPH_CANVAS_SIZE;
    canvas.height = GLYPH_CANVAS_SIZE;
    const context = canvas.getContext('2d')!;

    context.fillStyle = PLATE_FILL;
    context.fillRect(0, 0, GLYPH_CANVAS_SIZE, GLYPH_CANVAS_SIZE);

    context.strokeStyle = PLATE_BORDER;
    context.lineWidth = 2;
    context.strokeRect(1, 1, GLYPH_CANVAS_SIZE - 2, GLYPH_CANVAS_SIZE - 2);

    context.fillStyle = GLYPH_COLOR;
    // Render spec glyph recipe: parchment numeral at ~44px monospace on the
    // 48px canvas — glyph height ≈0.30 world units (≈71% of the 0.42 plate).
    context.font = '44px monospace';
    context.textAlign = 'center';
    context.textBaseline = 'middle';
    context.fillText(String(count), GLYPH_CANVAS_SIZE / 2, GLYPH_CANVAS_SIZE / 2 + 1);

    texture = new CanvasTexture(canvas);
    // Render spec (facts panel): NearestFilter keeps the pixel-art register —
    // no linear smoothing on the magnified glyph.
    texture.magFilter = NearestFilter;
    glyphCache.set(count, texture);
  }
  return texture;
}

class CarriedBadge {
  mesh: Mesh<BufferGeometry, Material | Material[]>;

  constructor() {
    const geometry = new PlaneGeometry(BADGE_SIZE, BADGE_SIZE);
    const material = new MeshBasicMaterial({
      depthTest: false,
      transparent: true
    });
    this.mesh = new Mesh(geometry, material);
    this.mesh.renderOrder = BADGE_RENDER_ORDER;
    this.mesh.position.x = BADGE_OFFSET_X;
    this.mesh.position.y = BADGE_OFFSET_Y;
    this.mesh.visible = false;
  }

  // Pure presentation: shows the numeral for the given count, or hides the
  // badge entirely at 0 (UX UD3 — nothing at zero). Counts beyond the limit
  // are not reachable through the service's rules.
  SetCount(count: number) {
    if (count <= 0) {
      this.mesh.visible = false;
      return;
    }

    const clamped = Math.min(count, DWARF_CARRY_LIMIT);
    (this.mesh.material as MeshBasicMaterial).map = GetGlyphTexture(clamped);
    this.mesh.visible = true;
  }
}

export { CarriedBadge };