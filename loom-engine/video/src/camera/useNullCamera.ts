import { Easing, interpolate, spring } from 'remotion';

export interface NullCameraState {
  /** World-space camera position [x, y, z] for Three.js PerspectiveCamera */
  pos: [number, number, number];
  /** World-space lookAt target [x, y, z] */
  lookAt: [number, number, number];
  /** Directional motion-blur intensity in pixels [blurX, blurY] on whip/zoom cuts */
  blur: [number, number];
  /** Normalized whip-transition flash/scale punch (0 = calm, 1 = peak cut velocity) */
  cutVelocity: number;
  /** CSS 3D macro camera transform string synced to the same motion feel */
  cssTransform: string;
}

/**
 * Iman Gadzhi 12–15 fps stop-motion stepper ("Posterize Time").
 * Keeps 3D camera smooth at 30 fps while stepping tactile graphics/textures at 15 fps (step=2) or 10 fps (step=3).
 */
export function posterizeFrame(frame: number, step = 2): number {
  return Math.floor(frame / step) * step;
}

/**
 * Null-Stacked Continuous 3D Camera Rig:
 * 1. DriftNull  — constant low-frequency handheld float + slow Z-push (frame is NEVER static)
 * 2. FocusNull  — smooth cubic/spring camera move across the beat
 * 3. WhipNull   — velocity-peaked 8-frame entry/exit whip-pan or punch-zoom with directional blur
 */
export function computeNullCamera(opts: {
  localFrame: number;
  durationFrames: number;
  fps: number;
  basePos: [number, number, number];
  endPos: [number, number, number];
  lookAtStart: [number, number, number];
  lookAtEnd: [number, number, number];
  entryWhip?: 'left' | 'right' | 'up' | 'down' | 'zoom' | 'none';
  exitWhip?: 'left' | 'right' | 'up' | 'down' | 'zoom' | 'none';
}): NullCameraState {
  const {
    localFrame,
    durationFrames,
    fps,
    basePos,
    endPos,
    lookAtStart,
    lookAtEnd,
    entryWhip = 'zoom',
    exitWhip = 'right',
  } = opts;

  const t = localFrame / fps;
  const progress = interpolate(localFrame, [0, Math.max(1, durationFrames - 1)], [0, 1], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
    easing: Easing.inOut(Easing.cubic),
  });

  // 1. DriftNull: subtle continuous organic float so zero frames ever freeze
  const driftX = Math.sin(t * 0.75) * 0.16;
  const driftY = Math.cos(t * 0.55) * 0.1;
  const driftZ = -t * 0.04;

  // 2. FocusNull: smooth interpolation between start & end 3D anchors
  let x = basePos[0] + (endPos[0] - basePos[0]) * progress + driftX;
  let y = basePos[1] + (endPos[1] - basePos[1]) * progress + driftY;
  let z = basePos[2] + (endPos[2] - basePos[2]) * progress + driftZ;

  const lx = lookAtStart[0] + (lookAtEnd[0] - lookAtStart[0]) * progress;
  const ly = lookAtStart[1] + (lookAtEnd[1] - lookAtStart[1]) * progress;
  const lz = lookAtStart[2] + (lookAtEnd[2] - lookAtStart[2]) * progress;

  // 3. WhipNull: 9-frame velocity-peaked entry & 8-frame exit whip/zoom
  const inDur = 9;
  const outDur = 8;
  const inFrac =
    entryWhip === 'none'
      ? 0
      : 1 -
        interpolate(localFrame, [0, inDur], [0, 1], {
          extrapolateLeft: 'clamp',
          extrapolateRight: 'clamp',
          easing: Easing.out(Easing.exp),
        });
  const outFrac =
    exitWhip === 'none'
      ? 0
      : interpolate(localFrame, [Math.max(0, durationFrames - outDur), durationFrames], [0, 1], {
          extrapolateLeft: 'clamp',
          extrapolateRight: 'clamp',
          easing: Easing.in(Easing.exp),
        });

  let blurX = 0;
  let blurY = 0;
  let cssShiftX = 0;
  let cssShiftY = 0;
  let cssScaleBoost = 0;

  const applyWhip = (dir: string, mag: number, sign: 1 | -1) => {
    if (mag <= 0.001 || dir === 'none') return;
    if (dir === 'left') {
      x += sign * mag * 5.5;
      cssShiftX += sign * mag * 260;
      blurX = Math.max(blurX, mag * 24);
    } else if (dir === 'right') {
      x -= sign * mag * 5.5;
      cssShiftX -= sign * mag * 260;
      blurX = Math.max(blurX, mag * 24);
    } else if (dir === 'up') {
      y -= sign * mag * 3.8;
      cssShiftY -= sign * mag * 180;
      blurY = Math.max(blurY, mag * 20);
    } else if (dir === 'down') {
      y += sign * mag * 3.8;
      cssShiftY += sign * mag * 180;
      blurY = Math.max(blurY, mag * 20);
    } else if (dir === 'zoom') {
      z -= sign * mag * 3.2;
      cssScaleBoost += mag * 0.24;
      blurX = Math.max(blurX, mag * 10);
      blurY = Math.max(blurY, mag * 10);
    }
  };

  applyWhip(entryWhip, inFrac, 1);
  applyWhip(exitWhip, outFrac, -1);

  const cutVelocity = Math.min(1, Math.max(inFrac, outFrac));
  const cssScale = 1 + cssScaleBoost;
  const cssTransform = `translate3d(${cssShiftX.toFixed(1)}px, ${cssShiftY.toFixed(1)}px, 0) scale(${cssScale.toFixed(4)})`;

  return {
    pos: [x, y, z],
    lookAt: [lx, ly, lz],
    blur: [blurX, blurY],
    cutVelocity,
    cssTransform,
  };
}

/**
 * Critically damped spring for macro UI focal glides (zero cheap bounce).
 */
export function macroSpring(frame: number, fps: number, delay = 0): number {
  return spring({
    frame: Math.max(0, frame - delay),
    fps,
    config: { mass: 1.1, damping: 24, stiffness: 150 },
  });
}
