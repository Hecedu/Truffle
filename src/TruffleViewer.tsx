import React, { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader';
import { createPetPainter, makePetMaterial } from './pet3d';
import { petStyle, withDetail } from './petStyle';
import { petWorld, PetEvent } from './petWorld';

const truffleUrl: string = require('./Assets/truffle.glb');

export interface TruffleViewerProps {
  /** Size of the rendered image in real pixels. Lower = chunkier. */
  renderWidth?: number;
  renderHeight?: number;
  /** Each rendered pixel is drawn this many CSS pixels wide, with hard edges. */
  pixelScale?: number;
  /** Draws the scene this many times finer without changing its on-screen size
   *  (renderWidth/Height are multiplied by it, pixelScale divided). 1 = chunky. */
  detail?: number;
  /** Frames drawn per second; low values look like a 90s animated GIF. 0 = smooth. */
  framesPerSecond?: number;
  /** Seconds the truffle takes to pop into place when it spawns. */
  spawnSeconds?: number;
  /** Turns per second while it waits in its corner. */
  spinSpeed?: number;
  /** Distance of its home corner from the left and bottom of the page, in CSS pixels. */
  homeMargin?: number;
  /** How hard it falls when dropped, in CSS pixels per second squared. */
  gravity?: number;
  /** A truffle dropped up to this far below the platform still counts as landing on it. */
  landingTolerance?: number;
  /** An uneaten truffle on the platform gives up and respawns after this many seconds. */
  uneatenSeconds?: number;
}

export const TRUFFLE_VIEWER_DEFAULTS: Required<TruffleViewerProps> = {
  renderWidth: 36,
  renderHeight: 34,
  pixelScale: 2,
  detail: 1,
  framesPerSecond: 10,
  spawnSeconds: 0.7,
  spinSpeed: 0.12,
  homeMargin: 12,
  gravity: 1800,
  landingTolerance: 24,
  uneatenSeconds: 12,
};

// Grows from nothing, overshoots a little, then settles: a cartoon "pop".
function popScale(t: number) {
  if (t >= 1) {
    return 1;
  }
  const c = 2.2;
  return 1 + (c + 1) * Math.pow(t - 1, 3) + c * Math.pow(t - 1, 2);
}

function TruffleViewer(props: TruffleViewerProps) {
  const settings = withDetail({ ...TRUFFLE_VIEWER_DEFAULTS, ...props });
  const { renderWidth, renderHeight, pixelScale, framesPerSecond } = settings;
  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) {
      return undefined;
    }

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ canvas, antialias: petStyle.antialias, alpha: true });
    } catch {
      canvas.style.display = 'none';
      return undefined;
    }
    renderer.setPixelRatio(1);
    renderer.setSize(renderWidth, renderHeight, false);
    const painter = createPetPainter(renderer, renderWidth, renderHeight, pixelScale);

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(24, renderWidth / renderHeight, 0.1, 50);
    camera.position.set(0, 1.5, 4.3); // far enough back that the truffle is a pig-sized mouthful
    camera.lookAt(0, 0.62, 0);
    camera.updateMatrixWorld();

    scene.add(new THREE.AmbientLight(0xffffff, 0.9));
    const keyLight = new THREE.DirectionalLight(0xffffff, 1.3);
    keyLight.position.set(-2, 4, 3);
    scene.add(keyLight);

    const truffle = new THREE.Group();
    truffle.scale.setScalar(0);
    scene.add(truffle);

    const width = renderWidth * pixelScale;
    const height = renderHeight * pixelScale;
    // Where the truffle's underside is drawn inside the canvas, from its top.
    const underside = (1 - (new THREE.Vector3(0, 0, 0.3).project(camera).y + 1) / 2) * height;

    const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
    const clock = new THREE.Clock();
    let loaded = false;
    let disposed = false;
    let frame = 0;

    // --- what the truffle is doing ---------------------------------------
    // home -> drag -> fall -> (ground -> eaten | off the page) -> home ...
    let phase: 'home' | 'drag' | 'fall' | 'ground' | 'eaten' = 'home';
    let left = 0;
    let top = 0;
    let age = 0;                       // seconds in the current phase
    let spin = 0;
    let fallSpeed = 0;
    let landingTop: number | null = null; // where a fall ends, or null if it never does
    let grabX = 0;
    let grabY = 0;

    const place = () => {
      canvas.style.left = `${Math.round(left)}px`;
      canvas.style.top = `${Math.round(top)}px`;
      petWorld.truffleX = left + width / 2;
    };

    const goHome = () => {
      const margin = settingsRef.current.homeMargin;
      left = margin;
      top = window.innerHeight - margin - height;
      place();
    };

    const spawn = () => {
      phase = 'home';
      age = 0;
      truffle.scale.setScalar(0);
      canvas.style.cursor = 'grab';
      goHome();
    };

    const drop = () => {
      const s = settingsRef.current;
      const platform = petWorld.platform?.getBoundingClientRect();
      const centre = left + width / 2;
      landingTop = null;
      if (platform && centre >= platform.left && centre <= platform.right) {
        const ground = platform.bottom - petWorld.groundInset;
        if (top + underside <= ground + s.landingTolerance) {
          landingTop = ground - underside;
        }
      }
      phase = 'fall';
      age = 0;
      fallSpeed = 0;
      canvas.style.cursor = 'default';
      if (landingTop === null) {
        petWorld.emit('truffle-falling');
      }
    };

    const onPointerDown = (event: PointerEvent) => {
      if (!loaded || (phase !== 'home' && phase !== 'ground')) {
        return;
      }
      event.preventDefault();
      phase = 'drag';
      age = 0;
      grabX = event.clientX - left;
      grabY = event.clientY - top;
      try {
        canvas.setPointerCapture(event.pointerId); // keep receiving moves outside the canvas
      } catch {
        // not every pointer can be captured; dragging still works over the canvas
      }
      canvas.style.cursor = 'grabbing';
      truffle.scale.setScalar(1);
      petWorld.emit('truffle-grabbed');
    };
    const onPointerMove = (event: PointerEvent) => {
      if (phase !== 'drag') {
        return;
      }
      // The truffle itself follows the pointer smoothly; only its picture is choppy.
      left = event.clientX - grabX;
      top = event.clientY - grabY;
      place();
    };
    const onPointerUp = () => {
      if (phase === 'drag') {
        drop();
      }
    };
    const onResize = () => {
      if (phase === 'home') {
        goHome();
      }
    };
    const onPetEvent = (event: PetEvent) => {
      if (event === 'truffle-eaten' && phase === 'ground') {
        phase = 'eaten';
        age = 0;
        canvas.style.cursor = 'default';
      }
    };
    canvas.addEventListener('pointerdown', onPointerDown);
    canvas.addEventListener('pointermove', onPointerMove);
    canvas.addEventListener('pointerup', onPointerUp);
    canvas.addEventListener('pointercancel', onPointerUp);
    window.addEventListener('resize', onResize);
    const unsubscribe = petWorld.subscribe(onPetEvent);

    const step = (delta: number) => {
      const s = settingsRef.current;
      age += delta;
      if (phase === 'home') {
        const t = s.spawnSeconds > 0 && !reducedMotion ? age / s.spawnSeconds : 1;
        truffle.scale.setScalar(popScale(t));
        if (!reducedMotion) {
          spin += delta * s.spinSpeed * Math.PI * 2;
        }
      } else if (phase === 'drag') {
        spin += delta * 2.5; // it twirls while it dangles from the pointer
      } else if (phase === 'fall') {
        fallSpeed += s.gravity * delta;
        top += fallSpeed * delta;
        spin += delta * 4;
        if (landingTop !== null && top >= landingTop) {
          top = landingTop;
          phase = 'ground';
          age = 0;
          canvas.style.cursor = 'grab';
          petWorld.emit('truffle-landed');
        } else if (top > window.innerHeight + 10) {
          petWorld.emit('truffle-lost');
          spawn();
        }
        place();
      } else if (phase === 'ground') {
        if (age > s.uneatenSeconds) { // nobody came for it
          petWorld.emit('truffle-lost');
          spawn();
        }
      } else if (phase === 'eaten') {
        const t = Math.min(1, age / 0.3);
        truffle.scale.setScalar(1 - t);
        if (t >= 1) {
          spawn();
        }
      }
      truffle.rotation.y = spin;
    };

    new GLTFLoader().load(truffleUrl, (gltf) => {
      if (disposed) {
        return;
      }
      // The current pet style instead of glTF's PBR (by default, glossy 90s CG).
      gltf.scene.traverse((node) => {
        const mesh = node as THREE.Mesh;
        if (!mesh.isMesh) {
          return;
        }
        const source = mesh.material as THREE.MeshStandardMaterial;
        mesh.material = makePetMaterial(source.map, { shininess: 60, specular: 0x999999, flatShading: true });
        source.dispose();
      });
      truffle.add(gltf.scene);
      loaded = true;
      spawn();
    });
    goHome();

    // Time only advances in whole "GIF frame" steps; nothing is redrawn between them.
    const frameSeconds = framesPerSecond > 0 ? 1 / framesPerSecond : 0;
    let pending = frameSeconds;

    const tick = () => {
      frame = requestAnimationFrame(tick);
      let delta = Math.min(clock.getDelta(), 0.25);
      if (frameSeconds > 0) {
        pending += delta;
        if (pending < frameSeconds) {
          return;
        }
        const steps = Math.min(Math.floor(pending / frameSeconds), 5);
        pending = Math.min(pending - steps * frameSeconds, frameSeconds);
        delta = steps * frameSeconds;
      }
      if (loaded) {
        step(delta);
      }
      painter.paint(scene, camera);
    };
    tick();

    return () => {
      disposed = true;
      cancelAnimationFrame(frame);
      unsubscribe();
      canvas.removeEventListener('pointerdown', onPointerDown);
      canvas.removeEventListener('pointermove', onPointerMove);
      canvas.removeEventListener('pointerup', onPointerUp);
      canvas.removeEventListener('pointercancel', onPointerUp);
      window.removeEventListener('resize', onResize);
      scene.traverse((node) => {
        const mesh = node as THREE.Mesh;
        if (mesh.isMesh) {
          mesh.geometry.dispose();
          const material = mesh.material as THREE.MeshPhongMaterial;
          material.map?.dispose();
          material.dispose();
        }
      });
      painter.dispose();
      renderer.dispose();
    };
  }, [renderWidth, renderHeight, pixelScale, framesPerSecond]);

  return (
    <canvas
      ref={canvasRef}
      className='truffle-truffle'
      width={renderWidth}
      height={renderHeight}
      style={{ width: renderWidth * pixelScale, height: renderHeight * pixelScale }}
      role='img'
      aria-label='A truffle. Drag it onto the line to feed the pig.'
    />
  );
}

export default TruffleViewer;
