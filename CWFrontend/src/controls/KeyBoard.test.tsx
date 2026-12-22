import { Vector3 } from 'three';
import { KeyBoard } from './KeyBoard';
import { InteractionService } from '_services/index';

// CAV-021 test design suite KEY: the window keydown/keyup surface — WASD/arrows
// movement and the Esc (27) deselect branch (architecture D4). KeyBoard's real
// listeners live on window; jsdom fires real KeyboardEvents, so no container
// double is needed — only the InteractionService singleton is stubbed.

// InteractionService double at the singleton boundary (established pattern).
function stubInteractionService() {
  (InteractionService as any).Instance = { Deselect: jest.fn() };
}

function makeKeyBoard(movement = new Vector3(0, 0, 0), cameraSpeed = 3) {
  const keyboard = new KeyBoard(movement, cameraSpeed);
  return { keyboard, movement };
}

// jsdom KeyboardEvent keeps `which` writable (the KeyBoard reads e.which —
// the repo's pre-KeyboardEvent.code convention).
function keyDown(which: number) {
  window.dispatchEvent(new KeyboardEvent('keydown', { which } as any));
}

function keyUp(which: number) {
  window.dispatchEvent(new KeyboardEvent('keyup', { which } as any));
}

describe('KeyBoard (CAV-021 KEY)', () => {
  // Every case binds real window listeners; leaked instances would fire
  // Esc/movement for every keyboard ever created in the suite (the Deselect
  // call counts multiply). Track and destroy each one per test.
  const keyboards: KeyBoard[] = [];

  beforeAll(() => {
    stubInteractionService();
  });

  afterEach(() => {
    while (keyboards.length > 0)
      keyboards.pop()!.Destroy();
    (InteractionService.Instance as any).Deselect.mockClear();
  });

  function makeKeyBoardTracked(movement = new Vector3(0, 0, 0), cameraSpeed = 3) {
    const { keyboard, movement: movementRef } = makeKeyBoard(movement, cameraSpeed);
    keyboards.push(keyboard);
    return { keyboard, movement: movementRef };
  }

  it('registers and unregisters its window listeners', () => {
    // Arrange
    const addSpy = jest.spyOn(window, 'addEventListener');
    const removeSpy = jest.spyOn(window, 'removeEventListener');
    makeKeyBoardTracked();

    // Assert — the constructor bound keydown + keyup to window.
    expect(addSpy).toHaveBeenCalledWith('keydown', expect.any(Function), false);
    expect(addSpy).toHaveBeenCalledWith('keyup', expect.any(Function), false);

    // Act
    keyboards[keyboards.length - 1].Destroy();

    // Assert
    expect(removeSpy).toHaveBeenCalledWith('keydown', expect.any(Function), false);
    expect(removeSpy).toHaveBeenCalledWith('keyup', expect.any(Function), false);

    addSpy.mockRestore();
    removeSpy.mockRestore();
  });

  it('KEY-01: Esc (27) deselects through the interaction service', () => {
    // Arrange
    makeKeyBoardTracked();

    // Act
    keyDown(27);

    // Assert
    expect((InteractionService.Instance as any).Deselect).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['A / left arrow', 65],
    ['left arrow', 37],
  ])('KEY-02: %s moves left on keydown', (_label: string, which: number) => {
    // Arrange
    const { movement } = makeKeyBoardTracked();

    // Act
    keyDown(which);

    // Assert
    expect(movement.x).toBe(-3);
  });

  it.each([
    ['D / right arrow', 68],
    ['right arrow', 39],
  ])('KEY-03: %s moves right on keydown', (_label: string, which: number) => {
    // Arrange
    const { movement } = makeKeyBoardTracked();

    // Act
    keyDown(which);

    // Assert
    expect(movement.x).toBe(3);
  });

  it.each([
    ['W / up arrow', 87],
    ['up arrow', 38],
  ])('KEY-04: %s moves up on keydown', (_label: string, which: number) => {
    // Arrange
    const { movement } = makeKeyBoardTracked();

    // Act
    keyDown(which);

    // Assert
    expect(movement.y).toBe(3);
  });

  it.each([
    ['S / down arrow', 83],
    ['down arrow', 40],
  ])('KEY-05: %s moves down on keydown', (_label: string, which: number) => {
    // Arrange
    const { movement } = makeKeyBoardTracked();

    // Act
    keyDown(which);

    // Assert
    expect(movement.y).toBe(-3);
  });

  it('KEY-06: keyup clears the corresponding movement', () => {
    // Arrange
    const { movement } = makeKeyBoardTracked();
    keyDown(68);

    // Act
    keyUp(68);

    // Assert
    expect(movement.x).toBe(0);
  });

  it('KEY-07: an unrelated key never touches movement or selection', () => {
    // Arrange
    const { movement } = makeKeyBoardTracked();

    // Act
    keyDown(70); // F
    keyUp(70);

    // Assert
    expect(movement.x).toBe(0);
    expect(movement.y).toBe(0);
    expect((InteractionService.Instance as any).Deselect).not.toHaveBeenCalled();
  });

  it('KEY-08: Esc does not disturb camera movement state', () => {
    // Arrange — moving right while Esc lands.
    const { movement } = makeKeyBoardTracked();
    keyDown(68);

    // Act
    keyDown(27);
    keyUp(68);

    // Assert
    expect((InteractionService.Instance as any).Deselect).toHaveBeenCalledTimes(1);
    expect(movement.x).toBe(0);
    expect(movement.y).toBe(0);
  });

  it('KEY-09: two directions combine into diagonal movement', () => {
    // Arrange
    const { movement } = makeKeyBoardTracked();
    keyDown(87);
    keyDown(68);

    // Assert
    expect(movement.x).toBe(3);
    expect(movement.y).toBe(3);
  });

  it('KEY-10: keyup without a prior matching keydown leaves movement untouched', () => {
    // Arrange — the CalculateMovement else-branch chain for the keyup path.
    const { movement } = makeKeyBoardTracked();

    // Act — an unbound keyup (no flags set by any keydown).
    keyUp(70);

    // Assert
    expect(movement.x).toBe(0);
    expect(movement.y).toBe(0);
  });

  it('KEY-11: each movement keyup clears its own flag (S/A/W keyup arms)', () => {
    // Arrange — all three remaining keyup arms pressed in one case.
    const { movement } = makeKeyBoardTracked();
    keyDown(83); // S
    keyDown(65); // A
    keyDown(87); // W
    expect(movement.y).toBe(-3); // net of S(-3) + W(+3)

    // Act + Assert — S keyup clears down.
    keyUp(83);
    expect(movement.y).toBe(3);

    // Act + Assert — A keyup clears left.
    keyUp(65);
    expect(movement.x).toBe(0);

    // Act + Assert — W keyup clears up.
    keyUp(87);
    expect(movement.y).toBe(0);
  });
});
