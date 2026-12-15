// Small helpers shared by the 90s-style 3D scenes.
import * as THREE from 'three';
import { GLTFLoader, GLTF } from 'three/examples/jsm/loaders/GLTFLoader';
import { petStyle } from './petStyle';

/** A material for a prop's palette texture in the current pet style. */
export function makePetMaterial(map: THREE.Texture | null, look: PropLook = {}): THREE.Material {
  if (petStyle.shading === 'flat') {
    return new THREE.MeshBasicMaterial({ map });
  }
  if (petStyle.shading === 'toon') {
    return new THREE.MeshToonMaterial({ map });
  }
  if (petStyle.shading === 'soft') {
    return new THREE.MeshPhongMaterial({ map, shininess: 8, specular: 0x222222 });
  }
  return new THREE.MeshPhongMaterial({
    map,
    shininess: look.shininess ?? 70,
    specular: look.specular ?? 0xffffff,
    flatShading: look.flatShading ?? false,
  });
}

export interface PropLook {
  shininess?: number;
  specular?: number;
  flatShading?: boolean;
}

/** Loads a .glb and swaps its PBR materials for ones in the current pet style,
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
        mesh.material = makePetMaterial(source.map, look);
        mesh.frustumCulled = false;
        source.dispose();
      });
      resolve(gltf);
    }, undefined, reject);
  });
}

const OUTLINE_VERTEX = `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }
`;

// Looks around each pixel for something drawn nearby. Where the pixel itself is
// empty but a neighbour within the line width is not, it becomes outline.
const OUTLINE_FRAGMENT = `
  uniform sampler2D scene;
  uniform vec2 texel;
  uniform float lineWidth;
  uniform float haloWidth;
  uniform vec3 lineColor;
  uniform vec3 haloColor;
  varying vec2 vUv;

  float reach(float radius) {
    float found = 0.0;
    for (int i = 0; i < 16; i++) {
      float angle = 6.2831853 * float(i) / 16.0;
      vec2 direction = vec2(cos(angle), sin(angle)) * texel;
      found = max(found, texture2D(scene, vUv + direction * radius).a);
      found = max(found, texture2D(scene, vUv + direction * radius * 0.5).a);
    }
    return found;
  }

  void main() {
    vec4 pixel = texture2D(scene, vUv);                 // premultiplied
    float line = reach(lineWidth);
    float halo = haloWidth > 0.0 ? reach(lineWidth + haloWidth) : 0.0;
    vec4 behind = vec4(lineColor * line, line);
    behind = behind + (1.0 - behind.a) * vec4(haloColor * halo, halo);
    gl_FragColor = pixel + (1.0 - pixel.a) * behind;
    #include <encodings_fragment>
  }
`;

export interface PetPainter {
  paint: (scene: THREE.Scene, camera: THREE.Camera) => void;
  dispose: () => void;
}

/** Returns the way to draw a pet scene in the current pet style. With no outline
 *  that is a plain render. With one, the scene is drawn to a texture first and
 *  then copied to the canvas with the outline added around it.
 *  `cssPixelSize` is how many CSS pixels one rendered pixel covers. */
export function createPetPainter(renderer: THREE.WebGLRenderer, width: number, height: number, cssPixelSize: number): PetPainter {
  const outline = petStyle.outline;
  if (!outline) {
    return {
      paint: (scene, camera) => renderer.render(scene, camera),
      dispose: () => undefined,
    };
  }
  const target = new THREE.WebGLRenderTarget(width, height, { samples: petStyle.antialias ? 4 : 0 });
  const material = new THREE.ShaderMaterial({
    uniforms: {
      scene: { value: target.texture },
      texel: { value: new THREE.Vector2(1 / width, 1 / height) },
      lineWidth: { value: outline.width / cssPixelSize },
      haloWidth: { value: (outline.halo?.width ?? 0) / cssPixelSize },
      lineColor: { value: new THREE.Color(outline.color) },
      haloColor: { value: new THREE.Color(outline.halo?.color ?? outline.color) },
    },
    vertexShader: OUTLINE_VERTEX,
    fragmentShader: OUTLINE_FRAGMENT,
    depthTest: false,
    depthWrite: false,
    // The shader's output is already premultiplied; write it as it is.
    blending: THREE.NoBlending,
  });
  const geometry = new THREE.PlaneGeometry(2, 2);
  const quad = new THREE.Mesh(geometry, material);
  quad.frustumCulled = false;
  const quadScene = new THREE.Scene();
  quadScene.add(quad);
  const quadCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1); // unused: the shader places the quad itself
  return {
    paint: (scene, camera) => {
      renderer.setRenderTarget(target);
      renderer.clear();
      renderer.render(scene, camera);
      renderer.setRenderTarget(null);
      renderer.render(quadScene, quadCamera);
    },
    dispose: () => {
      target.dispose();
      material.dispose();
      geometry.dispose();
    },
  };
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
