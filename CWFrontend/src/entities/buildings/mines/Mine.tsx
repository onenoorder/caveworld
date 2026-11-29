import { Vector3, MeshBasicMaterial, Material } from 'three';
import { TextureService } from '_services/index';
import { Building } from '_buildings/Building';

abstract class Mine extends Building {
  isMine: boolean = true;

  constructor(name: string, position: Vector3) {
    super(name, position, 1, 1, 0.5);
  }

  CreateMaterial(): Material {
    return new MeshBasicMaterial({
      map: TextureService.Instance.GetMineConstructionTexture(0),
      depthTest: false,
      transparent: true
    });
  }

  Build(delta: number) {
    this.buildProgress += delta;

    for (let stage = 1; stage <= 5; stage++) {
      if (this.state < stage && this.buildProgress >= this.buildTotal * (stage / 6)) {
        this.state = stage;
        (this.object.material as MeshBasicMaterial).map =
          TextureService.Instance.GetMineConstructionTexture(stage);
      }
    }

    if (this.state < 6 && this.IsBuild()) {
      this.state = 6;
      (this.object.material as MeshBasicMaterial).map =
        TextureService.Instance.GetMineTexture(this.name);
    }
  }
}

export { Mine };
