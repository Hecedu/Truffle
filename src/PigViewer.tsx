import React, { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader';
import { createPetPainter, makePetMaterial, PetPainter } from './pet3d';
import { petStyle, withDetail } from './petStyle';
import { petWorld, PetEvent } from './petWorld';

const pigUrl: string = require('./Assets/pig.glb');
const heartUrl: string = require('./Assets/heart.glb');
const zUrl: string = require('./Assets/z.glb');

export interface PigViewerProps {
  /** Width of the rendered image in real pixels. Lower = chunkier. */
  renderWidth?: number;
  /** Height of the rendered image in real pixels. */
  renderHeight?: number;
  /** Each rendered pixel is drawn this many CSS pixels wide, with hard edges.
   *  On-screen size is renderWidth x renderHeight times this. Use whole numbers. */
  pixelScale?: number;
  /** Draws the scene this many times finer without changing its on-screen size
   *  (renderWidth/Height are multiplied by it, pixelScale divided). 1 = chunky. */
  detail?: number;
  /** Frames drawn per second. Low values (8-12) look like a 90s animated GIF;
   *  0 draws every display frame (smooth). */
  framesPerSecond?: number;
  /** How fast the pig walks along its track, in CSS pixels per second. */
  walkSpeed?: number;
  /** Shortest and longest stroll, in CSS pixels. */
  minWalkDistance?: number;
  maxWalkDistance?: number;
  /** Shortest and longest pause between strolls, in seconds. */
  minRestSeconds?: number;
  maxRestSeconds?: number;
  /** A flare (trick) plays by itself after a random wait between these, in seconds. */
  minFlareSeconds?: number;
  maxFlareSeconds?: number;
  /** How many times faster than a stroll the pig runs after a truffle. */
  eagerness?: number;
  /** How long the pig chews a truffle before it celebrates, in seconds. */
  chewSeconds?: number;
}

// The look and the pet's temperament are set here: change these (or pass props).
export const PIG_VIEWER_DEFAULTS: Required<PigViewerProps> = {
  renderWidth: 56,
  renderHeight: 50,
  pixelScale: 2,
  detail: 1,
  framesPerSecond: 10,
  walkSpeed: 26,
  minWalkDistance: 30,
  maxWalkDistance: 220,
  minRestSeconds: 0.8,
  maxRestSeconds: 3,
  minFlareSeconds: 8,
  maxFlareSeconds: 18,
  eagerness: 3.2,
  chewSeconds: 1.6,
};

// The tricks. `clip` names an animation in pig.glb; `turn` is how far the pig
// turns away from the viewer (radians) so the trick reads well; `floaters` are
// little 3D props released over its head `from` seconds in; `bubble` is an
// optional text caption shown between `from` and `to` seconds into the trick.
interface Flare {
  clip: string;
  turn: number;
  floaters?: { kind: FloaterKind, from: number };
  bubble?: { text: string, from: number, to: number };
}

const FLARES: Flare[] = [
  { clip: 'Sleep', turn: 0.7, floaters: { kind: 'z', from: 0.9 } },
  { clip: 'Hop', turn: 0.3 },
  { clip: 'Dig', turn: 0.9 },
  { clip: 'Sniff', turn: 0.8 },
  { clip: 'Oink', turn: 0.3, bubble: { text: 'Oink!', from: 0.1, to: 1.1 } },
];

const WALK_TURN = 1.2;          // nearly side-on while walking, face still visible
const REST_TURN = 0.75;         // three-quarter view while standing still
const TURN_SPEED = 6;           // how quickly the pig swings round to a new heading
const FADE_SECONDS = 0.2;       // blend time between animations
const BLINK_EVERY_SECONDS = 3.2;

// Little 3D props that float up over the pig's head: hearts when it has been
// fed, Zs while it naps. They are drawn on their own small canvas above the
// pig, at the same chunky pixel scale. Each kind releases `count` props,
// `stagger` seconds apart, each living `life` seconds.
type FloaterKind = 'heart' | 'z';
const FLOATERS: Record<FloaterKind, { url: string, count: number, stagger: number, life: number, shininess: number }> = {
  heart: { url: heartUrl, count: 3, stagger: 0.3, life: 1.5, shininess: 80 },
  z: { url: zUrl, count: 3, stagger: 0.55, life: 1.9, shininess: 60 },
};
const FLOATERS_RENDER_WIDTH = 48;
const FLOATERS_RENDER_HEIGHT = 40;

const between = (min: number, max: number) => min + Math.random() * (max - min);

function PigViewer(props: PigViewerProps) {
  const settings = withDetail({ ...PIG_VIEWER_DEFAULTS, ...props });
  const { renderWidth, renderHeight, pixelScale, framesPerSecond } = settings;
  // The hearts and Zs are drawn as finely as the pig.
  const floatersWidth = Math.round(FLOATERS_RENDER_WIDTH * settings.detail);
  const floatersHeight = Math.round(FLOATERS_RENDER_HEIGHT * settings.detail);
  const settingsRef = useRef(settings);
  settingsRef.current = settings; // behaviour settings are read live, without restarting the scene
  const trackRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const bubbleRef = useRef<HTMLSpanElement>(null);
  const heartsRef = useRef<HTMLCanvasElement>(null);
  // The hearts and Zs float above the whole interface, so their canvas lives at the top
  // of the app rather than inside the pig's track, where panels around it would cover it.
  // The app root keeps it inside the era's styling (--pet-* properties).
  const floatersRoot = document.querySelector('.App') || document.body;

  useEffect(() => {
    const track = trackRef.current;
    const canvas = canvasRef.current;
    const bubble = bubbleRef.current;
    const heartsCanvas = heartsRef.current;
    if (!track || !canvas || !bubble || !heartsCanvas) {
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
    camera.position.set(0, 1.3, 4.6);
    camera.lookAt(0, 0.92, 0); // ground near the bottom edge, headroom above for the hop

    scene.add(new THREE.AmbientLight(0xffffff, 0.55));
    const keyLight = new THREE.DirectionalLight(0xffffff, 0.9);
    keyLight.position.set(-2, 4, 3);
    scene.add(keyLight);

    const turntable = new THREE.Group();
    scene.add(turntable);

    // --- floaters (hearts, Zs) --------------------------------------------
    const heartsScene = new THREE.Scene();
    const heartsCamera = new THREE.PerspectiveCamera(30, floatersWidth / floatersHeight, 0.1, 50);
    heartsCamera.position.set(0, 0, 6);
    heartsScene.add(new THREE.AmbientLight(0xffffff, 0.75));
    const heartsLight = new THREE.DirectionalLight(0xffffff, 1.0);
    heartsLight.position.set(-2, 3, 4);
    heartsScene.add(heartsLight);
    const floaters: Record<FloaterKind, THREE.Group[]> = { heart: [], z: [] };
    let heartsRenderer: THREE.WebGLRenderer | undefined;
    let heartsPainter: PetPainter | undefined;
    let floaterKind: FloaterKind = 'heart';
    let floaterTime = -1; // seconds since the props were released; negative = none showing

    const releaseFloaters = (kind: FloaterKind) => {
      floaterKind = kind;
      floaterTime = 0;
    };
    try {
      heartsRenderer = new THREE.WebGLRenderer({ canvas: heartsCanvas, antialias: petStyle.antialias, alpha: true });
      heartsRenderer.setPixelRatio(1);
      heartsRenderer.setSize(floatersWidth, floatersHeight, false);
      heartsPainter = createPetPainter(heartsRenderer, floatersWidth, floatersHeight, pixelScale);
    } catch {
      heartsRenderer = undefined; // no hearts, but the pig still works
    }

    const drawFloaters = (left: number) => {
      const props = floaters[floaterKind];
      const showing = floaterTime >= 0 && props.length > 0;
      heartsCanvas.style.display = showing ? 'block' : 'none';
      (Object.keys(floaters) as FloaterKind[]).forEach((kind) => {
        if (kind !== floaterKind || !showing) {
          floaters[kind].forEach((prop) => { prop.visible = false; });
        }
      });
      if (!showing || !heartsPainter) {
        return;
      }
      // Fixed to the viewport, above the pig wherever its track currently is on screen.
      const trackBox = track.getBoundingClientRect();
      const height = floatersHeight * pixelScale;
      heartsCanvas.style.left = `${trackBox.left + left + canvasWidth / 2 - (floatersWidth * pixelScale) / 2}px`;
      heartsCanvas.style.top = `${trackBox.bottom - settingsRef.current.renderHeight * pixelScale * 0.6 - height}px`;
      const { stagger, life, count } = FLOATERS[floaterKind];
      props.forEach((prop, index) => {
        const t = (floaterTime - index * stagger) / life; // 0..1 over its life
        if (t < 0 || t > 1) {
          prop.visible = false;
          return;
        }
        const pop = Math.min(1, t / 0.15);
        const fade = 1 - Math.max(0, (t - 0.72) / 0.28);
        prop.visible = true;
        if (floaterKind === 'heart') {
          // Hearts: side by side, straight up, spinning.
          prop.scale.setScalar(pop * (1 + 0.25 * (1 - pop)) * fade);
          prop.position.set((index - (count - 1) / 2) * 1.25 + 0.1 * Math.sin(t * 9 + index * 2), -0.95 + 1.9 * t, 0);
          prop.rotation.set(0, t * 7 + index, 0);
        } else {
          // Zs: one after another, drifting up and away, each bigger than the last,
          // rocking gently so their thickness catches the light.
          prop.scale.setScalar((0.7 + 0.3 * index) * pop * fade);
          prop.position.set(-0.9 + 0.8 * index + 0.4 * t, -1.0 + 0.4 * index + 0.9 * t, 0);
          prop.rotation.set(0, 0.4 * Math.sin(t * 5 + index), 0.12);
        }
      });
      heartsPainter.paint(heartsScene, heartsCamera);
    };

    const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
    const clock = new THREE.Clock();
    const canvasWidth = renderWidth * pixelScale;
    let disposed = false;
    let frame = 0;

    // --- animation -------------------------------------------------------
    let mixer: THREE.AnimationMixer | undefined;
    const actions: Record<string, THREE.AnimationAction> = {};
    let current: THREE.AnimationAction | undefined;
    let sinceBlink = 0;

    let whenFinished: (() => void) | undefined; // runs when the current one-shot clip ends

    const play = (name: string, once: boolean, then?: () => void, speed = 1) => {
      const next = actions[name];
      if (!next) {
        return;
      }
      next.timeScale = speed;
      if (next === current && !once) {
        return;
      }
      whenFinished = then;
      if (current && current !== next) {
        current.fadeOut(FADE_SECONDS);
      }
      next.reset();
      next.setLoop(once ? THREE.LoopOnce : THREE.LoopRepeat, once ? 1 : Infinity);
      next.clampWhenFinished = once;
      next.fadeIn(FADE_SECONDS).play();
      current = next;
    };

    // --- the pet's little brain -----------------------------------------
    // rest -> (walk | flare) -> rest -> ...   A click jumps straight to a flare.
    // A truffle overrides all of that:
    //   chase (it is being dragged) -> fetch (it landed) -> eat -> happy -> rest
    //   chase -> watch (it is falling past the platform) -> sad -> rest
    let state: 'rest' | 'walk' | 'flare' | 'chase' | 'fetch' | 'eat' | 'happy' | 'watch' | 'sad' = 'rest';
    let fetchGoal = 0;
    let fetchFacing = 1;
    let stateTime = 0;
    let bitten = false;

    let x = Math.max(0, (track.clientWidth - canvasWidth) / 2); // left edge of the canvas on the track
    let targetX = x;
    let yaw = 0.3;
    let targetYaw = yaw;
    let restLeft = 1;
    let untilFlare = between(settingsRef.current.minFlareSeconds, settingsRef.current.maxFlareSeconds);
    let flare: Flare | undefined;
    let flareTime = 0;
    let lastFlare: Flare | undefined;

    const maxX = () => Math.max(0, track.clientWidth - canvasWidth);

    const startRest = () => {
      const s = settingsRef.current;
      state = 'rest';
      flare = undefined;
      restLeft = between(s.minRestSeconds, s.maxRestSeconds);
      // Stay turned the way it was heading, eased back from side-on to a three-quarter view.
      const heading = targetYaw !== 0 ? targetYaw : yaw;
      targetYaw = (heading < 0 ? -1 : 1) * REST_TURN;
      play('Idle', false);
    };

    const startWalk = () => {
      const s = settingsRef.current;
      const limit = maxX();
      const distance = between(s.minWalkDistance, s.maxWalkDistance);
      let direction = Math.random() < 0.5 ? -1 : 1;
      let goal = Math.min(limit, Math.max(0, x + direction * distance));
      if (Math.abs(goal - x) < s.minWalkDistance) { // against a wall: go the other way
        direction = -direction;
        goal = Math.min(limit, Math.max(0, x + direction * distance));
      }
      if (Math.abs(goal - x) < 4) { // no room to walk at all
        startRest();
        return;
      }
      state = 'walk';
      targetX = goal;
      targetYaw = goal > x ? WALK_TURN : -WALK_TURN;
      play('Walk', false);
    };

    const startFlare = () => {
      const s = settingsRef.current;
      const choices = FLARES.filter((candidate) => candidate !== lastFlare && actions[candidate.clip]);
      if (choices.length === 0) {
        startRest();
        return;
      }
      flare = choices[Math.floor(Math.random() * choices.length)];
      lastFlare = flare;
      flareTime = 0;
      state = 'flare';
      untilFlare = between(s.minFlareSeconds, s.maxFlareSeconds);
      targetYaw = (yaw < 0 ? -1 : 1) * flare.turn;
      play(flare.clip, true, startRest);
    };

    // Where the truffle is, measured along the pig's track.
    const truffleOnTrack = () => petWorld.truffleX - track.getBoundingClientRect().left;

    // Runs towards a spot on the track; true once the pig is there.
    const runTowards = (goal: number, delta: number) => {
      const s = settingsRef.current;
      const step = s.walkSpeed * s.eagerness * delta;
      const clamped = Math.min(maxX(), Math.max(0, goal));
      if (Math.abs(clamped - x) <= Math.max(step, 5)) {
        return true;
      }
      targetYaw = clamped > x ? WALK_TURN : -WALK_TURN;
      x += clamped > x ? step : -step;
      play('Walk', false, undefined, 2);
      return false;
    };

    const onPetEvent = (event: PetEvent) => {
      if (!mixer) {
        return;
      }
      if (event === 'truffle-grabbed') {
        state = 'chase';
        flare = undefined;
      } else if (event === 'truffle-landed') {
        // Stop a snout's length short of the truffle, on whichever side the pig is.
        const reach = canvasWidth * 0.46;
        const spot = truffleOnTrack();
        let side = x + canvasWidth / 2 <= spot ? -1 : 1;
        if (spot + side * reach - canvasWidth / 2 < 0 || spot + side * reach - canvasWidth / 2 > maxX()) {
          side = -side;
        }
        fetchGoal = spot + side * reach - canvasWidth / 2;
        fetchFacing = -side;
        state = 'fetch';
        flare = undefined;
      } else if (event === 'truffle-falling') {
        state = 'watch';
        stateTime = 0;
        flare = undefined;
        targetYaw = truffleOnTrack() > x + canvasWidth / 2 ? 0.6 : -0.6;
        play('Idle', false);
      } else if (event === 'truffle-lost') {
        state = 'sad';
        flare = undefined;
        targetYaw = yaw < 0 ? -0.35 : 0.35;
        play('Sad', true, startRest);
      }
    };
    const unsubscribe = petWorld.subscribe(onPetEvent);
    petWorld.platform = track;

    const think = (delta: number) => {
      stateTime += delta;
      if (floaterTime >= 0) {
        const { stagger, life, count } = FLOATERS[floaterKind];
        floaterTime += delta;
        const napOver = floaterKind === 'z' && flare?.clip !== 'Sleep'; // woken early
        if (napOver || floaterTime > life + stagger * (count - 1)) {
          floaterTime = -1;
        }
      }
      if (state === 'chase') {
        // Keep right under the truffle; once there, bounce about begging for it.
        if (runTowards(truffleOnTrack() - canvasWidth / 2, delta)) {
          targetYaw = 0;
          play('Eager', false);
        }
      } else if (state === 'fetch') {
        if (runTowards(fetchGoal, delta)) {
          state = 'eat';
          stateTime = 0;
          bitten = false;
          targetYaw = fetchFacing * WALK_TURN;
          play('Eat', false);
        }
      } else if (state === 'eat') {
        const chew = settingsRef.current.chewSeconds;
        if (!bitten && stateTime > chew * 0.5) {
          bitten = true;
          petWorld.emit('truffle-eaten');
        }
        if (stateTime > chew) {
          state = 'happy';
          releaseFloaters('heart');
          targetYaw = 0.2;
          play('Hop', true, () => play('Hop', true, startRest)); // two happy jumps
        }
      } else if (state === 'watch') {
        if (stateTime > 6) {
          startRest();
        }
      } else if (state === 'happy' || state === 'sad') {
        // just waiting for the animation to finish
      } else {
        untilFlare -= delta;
      }
      if (state === 'rest') {
        restLeft -= delta;
        if (restLeft <= 0) {
          if (untilFlare <= 0) {
            startFlare();
          } else {
            startWalk();
          }
        }
      } else if (state === 'walk') {
        const step = settingsRef.current.walkSpeed * delta;
        const goal = Math.min(targetX, maxX());
        if (Math.abs(goal - x) <= step) {
          x = goal;
          startRest();
        } else {
          x += goal > x ? step : -step;
        }
      } else {
        const before = flareTime;
        flareTime += delta;
        if (flare?.floaters && before < flare.floaters.from && flareTime >= flare.floaters.from) {
          releaseFloaters(flare.floaters.kind);
        }
      }
      x = Math.min(x, maxX()); // the page may have been resized
      yaw += (targetYaw - yaw) * Math.min(1, delta * TURN_SPEED);
    };

    const draw = () => {
      const left = Math.round(x);
      canvas.style.transform = `translateX(${left}px)`;
      const text = flare?.bubble && flareTime >= flare.bubble.from && flareTime <= flare.bubble.to
        ? flare.bubble.text : '';
      if (bubble.textContent !== text) {
        bubble.textContent = text;
      }
      drawFloaters(left);
      bubble.style.left = `${left + canvasWidth / 2}px`;
      turntable.rotation.y = yaw;
      painter.paint(scene, camera);
    };

    new GLTFLoader().load(pigUrl, (gltf) => {
      if (disposed) {
        return;
      }
      // glTF only carries PBR materials; swap in one in the current pet style
      // (by default the hard, glossy highlight of 90s CG), keeping the palette texture.
      gltf.scene.traverse((node) => {
        const mesh = node as THREE.SkinnedMesh;
        if (!mesh.isMesh) {
          return;
        }
        const source = mesh.material as THREE.MeshStandardMaterial;
        mesh.material = makePetMaterial(source.map);
        mesh.frustumCulled = false;
        source.dispose();
      });
      gltf.scene.position.z = -0.15; // centre the pig (snout to tail) on the turntable
      turntable.add(gltf.scene);

      if (reducedMotion) {
        return; // a still pig: no animation, no wandering
      }
      const pigMixer = new THREE.AnimationMixer(gltf.scene);
      gltf.animations.forEach((clip) => {
        actions[clip.name] = pigMixer.clipAction(clip);
      });
      if (actions.Blink) {
        actions.Blink.setLoop(THREE.LoopOnce, 1);
      }
      pigMixer.addEventListener('finished', (event) => {
        if (event.action === current && whenFinished) {
          const next = whenFinished;
          whenFinished = undefined;
          next();
        }
      });
      mixer = pigMixer;
      startRest();
    });

    (Object.keys(FLOATERS) as FloaterKind[]).forEach((kind) => {
      const { url, count, shininess } = FLOATERS[kind];
      new GLTFLoader().load(url, (gltf) => {
        if (disposed) {
          return;
        }
        gltf.scene.traverse((node) => {
          const mesh = node as THREE.Mesh;
          if (!mesh.isMesh) {
            return;
          }
          const source = mesh.material as THREE.MeshStandardMaterial;
          mesh.material = makePetMaterial(source.map, { shininess, flatShading: true });
          source.dispose();
        });
        for (let index = 0; index < count; index += 1) {
          const prop = new THREE.Group();
          prop.add(index === 0 ? gltf.scene : gltf.scene.clone()); // clones share geometry and material
          prop.visible = false;
          heartsScene.add(prop);
          floaters[kind].push(prop);
        }
      });
    });

    const onClick = () => {
      if (mixer && (state === 'rest' || state === 'walk' || state === 'flare')) {
        startFlare(); // a click always gets a trick, even mid-walk or mid-nap
      }
    };
    canvas.addEventListener('click', onClick);

    // Time only advances in whole steps of one "GIF frame", so motion is
    // deliberately choppy; nothing is redrawn between steps.
    const frameSeconds = framesPerSecond > 0 ? 1 / framesPerSecond : 0;
    let pending = frameSeconds; // draw the first frame straight away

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
      if (mixer) {
        think(delta);
        mixer.update(delta);
        sinceBlink += delta;
        if (actions.Blink && sinceBlink > BLINK_EVERY_SECONDS && flare?.clip !== 'Sleep' && state !== 'sad') {
          sinceBlink = 0;
          actions.Blink.reset().play();
        }
      }
      draw();
    };
    tick();

    return () => {
      disposed = true;
      cancelAnimationFrame(frame);
      canvas.removeEventListener('click', onClick);
      unsubscribe();
      if (petWorld.platform === track) {
        petWorld.platform = null;
      }
      mixer?.stopAllAction();
      scene.traverse((node) => {
        const mesh = node as THREE.Mesh;
        if (mesh.isMesh) {
          mesh.geometry.dispose();
          const material = mesh.material as THREE.MeshPhongMaterial;
          material.map?.dispose();
          material.dispose();
        }
      });
      // Each kind's clones share one geometry and material; free them once.
      Object.values(floaters).forEach((props) => {
        const mesh = props[0]?.getObjectByProperty('isMesh', true) as THREE.Mesh | undefined;
        if (mesh) {
          mesh.geometry.dispose();
          const material = mesh.material as THREE.MeshPhongMaterial;
          material.map?.dispose();
          material.dispose();
        }
      });
      heartsPainter?.dispose();
      heartsRenderer?.dispose();
      painter.dispose();
      renderer.dispose();
    };
  }, [renderWidth, renderHeight, pixelScale, framesPerSecond, floatersWidth, floatersHeight]);

  return (
    <div ref={trackRef} className='truffle-pig-track' style={{ height: renderHeight * pixelScale }}>
      <span
        ref={bubbleRef}
        className='truffle-pig-bubble'
        style={{ bottom: renderHeight * pixelScale * 0.72 }}
        aria-hidden='true'
      />
      {createPortal(
        <canvas
          ref={heartsRef}
          className='truffle-pig-hearts'
          width={floatersWidth}
          height={floatersHeight}
          style={{
            width: floatersWidth * pixelScale,
            height: floatersHeight * pixelScale,
            display: 'none',
          }}
          aria-hidden='true'
        />,
        floatersRoot,
      )}
      <canvas
        ref={canvasRef}
        className='truffle-pig'
        width={renderWidth}
        height={renderHeight}
        style={{ width: renderWidth * pixelScale, height: renderHeight * pixelScale }}
        role='img'
        aria-label='A pet pig wandering along the line. Click it to see a trick.'
      />
    </div>
  );
}

export default PigViewer;
