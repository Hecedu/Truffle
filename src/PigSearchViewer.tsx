import React, { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { createPetPainter, disposeScene, loadProp, runStepped } from './pet3d';
import { petStyle, withDetail } from './petStyle';

const pigUrl: string = require('./Assets/pig.glb');
const truffleUrl: string = require('./Assets/truffle.glb');
const heartUrl: string = require('./Assets/heart.glb');

// The loading-screen scene: the pig hunts for truffles for as long as the
// search takes. It trots to a spot, sniffs, digs up a mound of earth, and
// usually finds a truffle (which it eats, to hearts) but sometimes nothing
// (which makes it sulk), then trots off to try somewhere else.

export interface PigSearchViewerProps {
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
  /** Chance (0-1) that a dig turns up a truffle. It never fails twice in a row. */
  findChance?: number;
  /** Text read by screen readers in place of the picture. */
  label?: string;
}

export const PIG_SEARCH_VIEWER_DEFAULTS: Required<PigSearchViewerProps> = {
  renderWidth: 120,
  renderHeight: 64,
  pixelScale: 2,
  detail: 1,
  framesPerSecond: 10,
  findChance: 0.75,
  label: 'A pig digging for truffles while the archive search runs',
};

const FIELD_HALF_WIDTH = 2.3;  // how far from the middle the pig wanders (the pig is 2 long)
const TROT_SPEED = 1.5;        // world units per second
const SIDE_ON = 1.2;           // heading while trotting, in radians from facing the viewer
const AT_WORK = 0.95;          // heading while sniffing, digging and eating
const SNOUT_REACH = 1.2;       // how far ahead of the pig's middle the hole is dug
const HEART_COUNT = 3;
const DIRT_COUNT = 5;

type Phase = 'trot' | 'sniff' | 'dig' | 'reveal' | 'eat' | 'cheer' | 'sulk' | 'pause';

function PigSearchViewer(props: PigSearchViewerProps) {
  const { renderWidth, renderHeight, pixelScale, framesPerSecond, findChance, label } = withDetail({
    ...PIG_SEARCH_VIEWER_DEFAULTS, ...props,
  });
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
    const camera = new THREE.PerspectiveCamera(20, renderWidth / renderHeight, 0.1, 60);
    camera.position.set(0, 2.2, 11.5);
    camera.lookAt(0, 1.85, 0); // ground near the bottom edge; room above for hops and hearts

    scene.add(new THREE.AmbientLight(0xffffff, 0.6));
    const keyLight = new THREE.DirectionalLight(0xffffff, 0.95);
    keyLight.position.set(-2, 4, 3);
    scene.add(keyLight);

    // --- the cast ----------------------------------------------------------
    const pig = new THREE.Group();          // moves and turns the pig
    scene.add(pig);

    const earth = new THREE.MeshPhongMaterial({ color: 0x6f4a2e, shininess: 20, specular: 0x554433, flatShading: true });
    const mound = new THREE.Mesh(new THREE.ConeGeometry(0.5, 0.34, 7), earth);
    mound.visible = false;
    scene.add(mound);

    const dirtGeometry = new THREE.TetrahedronGeometry(0.09);
    const dirt = Array.from({ length: DIRT_COUNT }, () => {
      const clod = new THREE.Mesh(dirtGeometry, earth);
      clod.visible = false;
      scene.add(clod);
      return clod;
    });

    const truffle = new THREE.Group();
    truffle.visible = false;
    scene.add(truffle);

    const hearts: THREE.Group[] = [];

    const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
    let disposed = false;
    let mixer: THREE.AnimationMixer | undefined;
    const actions: Record<string, THREE.AnimationAction> = {};
    let current: THREE.AnimationAction | undefined;

    const play = (name: string, once = false, speed = 1) => {
      const next = actions[name];
      if (!next) {
        return 0;
      }
      next.timeScale = speed;
      if (next !== current || once) {
        if (current && current !== next) {
          current.fadeOut(0.2);
        }
        next.reset();
        next.setLoop(once ? THREE.LoopOnce : THREE.LoopRepeat, once ? 1 : Infinity);
        next.clampWhenFinished = once;
        next.fadeIn(0.2).play();
        current = next;
      }
      return next.getClip().duration / speed;
    };

    // --- the hunt ----------------------------------------------------------
    let phase: Phase = 'pause';
    let time = 0;          // seconds in this phase
    let length = 0.4;      // how long this phase lasts
    let pigX = -1.2;
    let goalX = pigX;
    let facing = 1;        // +1 = heading right, -1 = heading left
    let yaw = 0.4;
    let goalYaw = yaw;
    let holeX = 0;
    let moundSize = 0;     // 0..1
    let moundGoal = 0;
    let lastDigFailed = false;
    let sinceBlink = 0;
    let heartsTime = -1;

    const begin = (next: Phase, seconds: number) => {
      phase = next;
      time = 0;
      length = seconds;
    };

    const startTrot = () => {
      // Pick somewhere new that is a decent walk away.
      let next = pigX;
      for (let attempt = 0; attempt < 8 && Math.abs(next - pigX) < 1.4; attempt += 1) {
        next = (Math.random() * 2 - 1) * FIELD_HALF_WIDTH;
      }
      facing = next >= pigX ? 1 : -1;
      // Stop short so the hole it digs in front of itself stays in the picture.
      goalX = Math.max(-FIELD_HALF_WIDTH, Math.min(FIELD_HALF_WIDTH, next)) - facing * 0.4;
      goalYaw = facing * SIDE_ON;
      moundGoal = 0; // the old hole fills in as it leaves
      play('Walk', false, 1.4);
      begin('trot', Infinity);
    };

    const advance = () => {
      if (phase === 'pause') {
        startTrot();
      } else if (phase === 'trot') {
        goalYaw = facing * AT_WORK;
        begin('sniff', play('Sniff', true));
      } else if (phase === 'sniff') {
        holeX = pigX + facing * SNOUT_REACH;
        moundGoal = 1;
        begin('dig', play('Dig', true, 0.8));
      } else if (phase === 'dig') {
        const found = lastDigFailed || Math.random() < findChance;
        lastDigFailed = !found;
        if (found) {
          truffle.visible = true;
          play('Eager');
          begin('reveal', 1.1);
        } else {
          goalYaw = facing * 0.4;
          begin('sulk', play('Sad', true, 1.5));
        }
      } else if (phase === 'reveal') {
        play('Eat');
        begin('eat', 1.5);
      } else if (phase === 'eat') {
        truffle.visible = false;
        heartsTime = 0;
        goalYaw = facing * 0.3;
        begin('cheer', play('Hop', true) + 0.9);
      } else {
        goalYaw = facing * 0.4;
        play('Idle');
        begin('pause', 0.5);
      }
    };

    const step = (delta: number) => {
      if (mixer && !reducedMotion) {
        time += delta;
        if (phase === 'trot') {
          const stride = TROT_SPEED * delta;
          if (Math.abs(goalX - pigX) <= stride) {
            pigX = goalX;
            advance();
          } else {
            pigX += goalX > pigX ? stride : -stride;
          }
        } else if (time >= length) {
          advance();
        }
        yaw += (goalYaw - yaw) * Math.min(1, delta * 6);
        moundSize += (moundGoal - moundSize) * Math.min(1, delta * (moundGoal > moundSize ? 0.9 : 3));

        // The mound, and clods of earth flying out behind the pig while it digs.
        mound.visible = moundSize > 0.03;
        mound.position.set(holeX, 0.17 * moundSize, 0.45);
        mound.scale.set(0.6 + 0.4 * moundSize, moundSize, 0.6 + 0.4 * moundSize);
        dirt.forEach((clod, index) => {
          const flight = (time * 1.6 + index / DIRT_COUNT) % 1;
          clod.visible = phase === 'dig' && time > 0.4 && time < length - 0.3;
          clod.position.set(
            holeX - facing * (0.2 + (0.9 + 0.25 * index) * flight),
            0.1 + (0.9 + 0.12 * index) * Math.sin(Math.PI * flight),
            0.45 + 0.12 * (index - 2),
          );
          clod.rotation.set(flight * 9, flight * 7 + index, 0);
        });

        // The truffle pops out of the mound, then gets eaten.
        if (truffle.visible) {
          const pop = phase === 'reveal' ? Math.min(1, time / 0.5) : 1;
          const eaten = phase === 'eat' ? Math.min(1, Math.max(0, (time - 0.6) / 0.4)) : 0;
          truffle.position.set(holeX, 0.3 + (phase === 'reveal' ? 0.9 * Math.sin(Math.PI * pop) : 0), 0.45);
          truffle.scale.setScalar(0.6 * Math.min(1, pop * 1.5) * (1 - eaten));
          truffle.rotation.y += delta * (phase === 'reveal' ? 6 : 0);
        }

        // Hearts over a well-fed pig.
        if (heartsTime >= 0) {
          heartsTime += delta;
          if (heartsTime > 1.5 + 0.3 * (HEART_COUNT - 1)) {
            heartsTime = -1;
          }
        }
        hearts.forEach((heart, index) => {
          const t = heartsTime < 0 ? -1 : (heartsTime - index * 0.3) / 1.5;
          heart.visible = t >= 0 && t <= 1;
          if (heart.visible) {
            const pop = Math.min(1, t / 0.15);
            const fade = 1 - Math.max(0, (t - 0.72) / 0.28);
            heart.scale.setScalar(0.5 * pop * fade);
            heart.position.set(pigX + (index - (HEART_COUNT - 1) / 2) * 0.65, 1.9 + 1.2 * t, 0.3);
            heart.rotation.y = t * 7 + index;
          }
        });

        mixer.update(delta);
        sinceBlink += delta;
        if (actions.Blink && sinceBlink > 3.2 && phase !== 'sulk') {
          sinceBlink = 0;
          actions.Blink.reset().play();
        }
      }
      pig.position.x = pigX;
      pig.rotation.y = yaw;
      painter.paint(scene, camera);
    };

    loadProp(pigUrl).then((gltf) => {
      if (disposed) {
        return;
      }
      gltf.scene.position.z = -0.15; // centre the pig (snout to tail) on its turning point
      pig.add(gltf.scene);
      const pigMixer = new THREE.AnimationMixer(gltf.scene);
      gltf.animations.forEach((clip) => {
        actions[clip.name] = pigMixer.clipAction(clip);
      });
      actions.Blink?.setLoop(THREE.LoopOnce, 1);
      mixer = pigMixer;
      play('Idle');
    }).catch(() => undefined);
    loadProp(truffleUrl, { shininess: 60, specular: 0x999999, flatShading: true }).then((gltf) => {
      if (!disposed) {
        truffle.add(gltf.scene);
      }
    }).catch(() => undefined);
    loadProp(heartUrl, { shininess: 80, flatShading: true }).then((gltf) => {
      if (disposed) {
        return;
      }
      for (let index = 0; index < HEART_COUNT; index += 1) {
        const heart = new THREE.Group();
        heart.add(index === 0 ? gltf.scene : gltf.scene.clone());
        heart.visible = false;
        scene.add(heart);
        hearts.push(heart);
      }
    }).catch(() => undefined);

    const stop = runStepped(framesPerSecond, step);

    return () => {
      disposed = true;
      stop();
      mixer?.stopAllAction();
      disposeScene(scene);
      painter.dispose();
      renderer.dispose();
    };
  }, [renderWidth, renderHeight, pixelScale, framesPerSecond, findChance]);

  return (
    <canvas
      ref={canvasRef}
      className='truffle-loading__scene'
      width={renderWidth}
      height={renderHeight}
      style={{ width: renderWidth * pixelScale, aspectRatio: `${renderWidth} / ${renderHeight}` }}
      role='img'
      aria-label={label}
    />
  );
}

export default PigSearchViewer;
