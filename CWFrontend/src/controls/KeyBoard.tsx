import { Vector3 } from 'three';
import { InteractionService } from '_services/index';

class KeyBoard {
    moveUp: boolean = false;
    moveRight: boolean = false;
    moveDown: boolean = false;
    moveLeft: boolean = false;
    movement: Vector3;
    cameraSpeed: number;
    // Bound handler references (CAV-021): Destroy must remove the SAME
    // function objects the constructor registered — bind-in-place leaks
    // listeners on every KeyBoard (window-surface cleanup correctness).
    private keyDownHandler: (e: any) => void;
    private keyUpHandler: (e: any) => void;

    constructor(movement: Vector3, cameraSpeed: number) {
        this.movement = movement;
        this.cameraSpeed = cameraSpeed;

        this.keyDownHandler = this.KeyDown.bind(this);
        this.keyUpHandler = this.KeyUp.bind(this);
        window.addEventListener('keydown', this.keyDownHandler, false);
        window.addEventListener('keyup', this.keyUpHandler, false);
    }

    Destroy() {
        window.removeEventListener('keydown', this.keyDownHandler, false);
        window.removeEventListener('keyup', this.keyUpHandler, false);
    }
    

    CalculateMovement() {
        this.movement.x = 0;
        this.movement.y = 0;
    
        if (this.moveUp)
          this.movement.y = this.cameraSpeed;
        if (this.moveRight)
          this.movement.x = this.cameraSpeed;
        if (this.moveDown)
          this.movement.y = -this.cameraSpeed;
        if (this.moveLeft)
          this.movement.x = -this.cameraSpeed;
      }
    
            KeyDown(e: any) {
        if (e.which === 68 || e.which === 39) // D
          this.moveRight = true;
        else if (e.which === 83 || e.which === 40) // S
          this.moveDown = true;
        else if (e.which === 65 || e.which === 37) // A
          this.moveLeft = true;
        else if (e.which === 87 || e.which === 38) // W
          this.moveUp = true;
        else if (e.which === 27) // Esc — CAV-021 (architecture D4)
          InteractionService.Instance.Deselect();

        this.CalculateMovement();
      }
    
      KeyUp(e: any) {
        if (e.which === 68 || e.which === 39) // D
          this.moveRight = false;
        else if (e.which === 83 || e.which === 40) // S
          this.moveDown = false;
        else if (e.which === 65 || e.which === 37) // A
          this.moveLeft = false;
        else if (e.which === 87 || e.which === 38) // W
          this.moveUp = false;
    
        this.CalculateMovement();
      }
}

export { KeyBoard };