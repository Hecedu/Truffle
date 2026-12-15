// Small helpers shared by the 90s-style 3D scenes.
import * as THREE from 'three';
import { GLTFLoader, GLTF } from 'three/examples/jsm/loaders/GLTFLoader';

export interface PropLook {
  shininess?: number;
  specular?: number;
  flatShading?: boolean;
}

/** Loads a .glb and swaps its PBR materials for glossy Phong ones (the 90s CG highlight),
 *  keeping each model's palette texture. */
export function loadProp(url: string, look: PropLook = {}): Promise<GLTF> {
  return new Promise((resolve, reject) => {
    new GLTFLoader().load(url, (gltf) => {
      gltf.scene.traverse((node) => {
        const mesh = node as THREE.Mesh;
        if (!mesh.isMesh) {
          return;
        }
        const source = mesh.material as THREE.MeshStandardMaterial;
        mesh.material = new THREE.MeshPhongMaterial({
          map: source.map,
          shininess: look.shininess ?? 70,
          specular: look.specular ?? 0xffffff,
          flatShading: look.flatShading ?? false,
        });
        mesh.frustumCulled = false;
        source.dispose();
      });
      resolve(gltf);
    }, undefined, reject);
  });
}

/** Calls `step(seconds)` in whole "GIF frame" steps, `framesPerSecond` times a second
 *  (0 = every display frame). Returns a function that stops it. */
export function runStepped(framesPerSecond: number, step: (delta: number) => void): () => void {
  const clock = new THREE.Clock();
  const frameSeconds = framesPerSecond > 0 ? 1 / framesPerSecond : 0;
  let pending = frameSeconds; // draw the first frame straight away
  let frame = 0;
  const tick = () => {
    frame = requestAnimationFrame(tick);
    let delta = Math.min(clock.getDelta(), 0.25);
    if (frameSeconds > 0) {
      pending += delta;
      if (pending < frameSeconds) {
        return;
      }
      // Usually one step; several if the browser was slow, so speed stays true.
      const steps = Math.min(Math.floor(pending / frameSeconds), 5);
      pending = Math.min(pending - steps * frameSeconds, frameSeconds);
      delta = steps * frameSeconds;
    }
    step(delta);
  };
  tick();
  return () => cancelAnimationFrame(frame);
}

/** Frees every geometry, material and texture in a scene. Shared ones are freed once. */
export function disposeScene(scene: THREE.Scene) {
  const seen = new Set<unknown>();
  scene.traverse((node) => {
    const mesh = node as THREE.Mesh;
    if (!mesh.isMesh) {
      return;
    }
    const material = mesh.material as THREE.MeshPhongMaterial;
    [mesh.geometry, material.map, material].forEach((resource) => {
      if (resource && !seen.has(resource)) {
        seen.add(resource);
        resource.dispose();
      }
    });
  });
}
