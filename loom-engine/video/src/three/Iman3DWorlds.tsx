import React, { useEffect, useMemo } from 'react';
import { ThreeCanvas } from '@remotion/three';
import { useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { interpolate, useCurrentFrame, useVideoConfig } from 'remotion';
import { NullCameraState } from '../camera/useNullCamera';

export type WorldSceneId =
  | 'google_visibility'
  | 'missed_calls_clock'
  | 'ai_receptionist_core'
  | 'wasted_drive_highway'
  | 'kitchen_vs_site'
  | 'gbp_photo_monolith'
  | 'kill_bloat_implode'
  | 'cta_vault_dial'
  | 'macro_ui_backdrop';

const CameraSync: React.FC<{ cam: NullCameraState }> = ({ cam }) => {
  const { camera } = useThree();
  useEffect(() => {
    camera.position.set(cam.pos[0], cam.pos[1], cam.pos[2]);
    camera.lookAt(cam.lookAt[0], cam.lookAt[1], cam.lookAt[2]);
    camera.updateProjectionMatrix();
  }, [camera, cam.pos[0], cam.pos[1], cam.pos[2], cam.lookAt[0], cam.lookAt[1], cam.lookAt[2]]);
  return null;
};

/**
 * Infinite Iman Gadzhi Dark Architectural 3D Floor Grid + Atmospheric Fog + Spotlights.
 */
const ArchitecturalFloorAndLights: React.FC<{ accent: string; secondary?: string }> = ({
  accent,
  secondary = '#3B6EA5',
}) => {
  return (
    <>
      <color attach="background" args={['#0A0C11']} />
      <fogExp2 attach="fog" args={['#0A0C11', 0.055]} />
      <ambientLight intensity={0.35} />
      <spotLight
        position={[4, 11, 6]}
        angle={0.55}
        penumbra={0.85}
        intensity={4.2}
        color={accent}
      />
      <pointLight position={[-7, 4, -4]} intensity={2.2} color={secondary} />
      <pointLight position={[0, 2, 7]} intensity={1.4} color="#FFFFFF" />
      {/* 90-degree perspective floor grid */}
      <gridHelper args={[60, 60, accent, '#1E2430']} position={[0, -2.2, 0]} />
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -2.22, 0]}>
        <planeGeometry args={[80, 80]} />
        <meshStandardMaterial color="#090B10" roughness={0.65} metalness={0.35} />
      </mesh>
    </>
  );
};

/**
 * 01 — 3 Towering Spotlighted Competitor Monoliths (#1, #2, #3) vs. Dimmed Wireframe Prospect Pin
 */
const GoogleVisibilityWorld: React.FC<{ localFrame: number; accent: string }> = ({
  localFrame,
  accent,
}) => {
  const rise = interpolate(localFrame, [0, 36], [0, 1], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });
  const pulse = 0.8 + 0.2 * Math.sin(localFrame * 0.12);

  return (
    <group>
      {/* Top 3 glowing Map Pack towers */}
      {[
        { x: -2.8, h: 4.4, z: -1.5 },
        { x: -0.6, h: 3.6, z: -2.0 },
        { x: 1.5, h: 2.9, z: -1.4 },
      ].map((t, idx) => (
        <group key={idx} position={[t.x, -2.2 + (t.h * rise) / 2, t.z]}>
          <mesh>
            <boxGeometry args={[1.35, Math.max(0.1, t.h * rise), 1.35]} />
            <meshPhysicalMaterial
              color="#141822"
              metalness={0.45}
              roughness={0.25}
              clearcoat={0.8}
              emissive={accent}
              emissiveIntensity={idx === 0 ? 0.28 * pulse : 0.12}
            />
          </mesh>
          <mesh position={[0, (t.h * rise) / 2 + 0.12, 0]}>
            <boxGeometry args={[1.4, 0.08, 1.4]} />
            <meshBasicMaterial color={accent} />
          </mesh>
        </group>
      ))}

      {/* Dimmed wireframe prospect monolith off-route */}
      <mesh position={[4.2, -0.7, -3.2]} rotation={[0, localFrame * 0.012, 0]}>
        <boxGeometry args={[1.3, 2.8, 1.3]} />
        <meshStandardMaterial color="#4B5563" wireframe />
      </mesh>

      {/* Glowing orbital search rings */}
      <mesh rotation={[Math.PI / 2, 0, localFrame * 0.015]} position={[-1.4, 0.8, -1.6]}>
        <torusGeometry args={[3.4, 0.03, 12, 80]} />
        <meshBasicMaterial color={accent} transparent opacity={0.55} />
      </mesh>
    </group>
  );
};

/**
 * 02A — 19:15 & 11:00 Mechanical 3D Clock + Vibrating Crimson Dark-Glass Smartphone Monolith
 */
const MissedCallsClockWorld: React.FC<{ localFrame: number; accent: string }> = ({
  localFrame,
  accent,
}) => {
  const buzz = Math.sin(localFrame * 1.45) * 0.11 * (localFrame % 34 < 16 ? 1 : 0);
  const minuteAngle = -localFrame * 0.08;
  const hourAngle = -localFrame * 0.015;

  return (
    <group>
      {/* 3D Architectural Clock Ring */}
      <group position={[-2.4, 0.7, -1.5]} rotation={[0, 0.25, 0]}>
        <mesh>
          <torusGeometry args={[1.85, 0.09, 16, 64]} />
          <meshStandardMaterial color={accent} metalness={0.7} roughness={0.25} />
        </mesh>
        <mesh position={[0, 0, -0.06]}>
          <circleGeometry args={[1.8, 48]} />
          <meshStandardMaterial color="#11151E" roughness={0.5} />
        </mesh>
        {/* Clock Hands */}
        <group rotation={[0, 0, minuteAngle]} position={[0, 0, 0.05]}>
          <mesh position={[0, 0.65, 0]}>
            <boxGeometry args={[0.07, 1.3, 0.04]} />
            <meshBasicMaterial color="#F4F6FA" />
          </mesh>
        </group>
        <group rotation={[0, 0, hourAngle]} position={[0, 0, 0.07]}>
          <mesh position={[0, 0.45, 0]}>
            <boxGeometry args={[0.1, 0.9, 0.04]} />
            <meshBasicMaterial color={accent} />
          </mesh>
        </group>
      </group>

      {/* Vibrating 3D Dark-Glass Smartphone Monolith */}
      <group position={[2.4 + buzz, 0.45, -1.1]} rotation={[0.08, -0.35 + buzz * 0.5, buzz * 0.6]}>
        <mesh>
          <boxGeometry args={[1.9, 3.6, 0.18]} />
          <meshPhysicalMaterial
            color="#10131B"
            metalness={0.75}
            roughness={0.18}
            clearcoat={1}
          />
        </mesh>
        {/* Glowing crimson missed-call screen */}
        <mesh position={[0, 0, 0.1]}>
          <planeGeometry args={[1.68, 3.32]} />
          <meshBasicMaterial color="#C85A4B" transparent opacity={0.25 + 0.15 * Math.sin(localFrame * 0.3)} />
        </mesh>
        <mesh position={[0, 0, 0.11]}>
          <ringGeometry args={[0.38, 0.48, 32]} />
          <meshBasicMaterial color="#EF6B5B" />
        </mesh>
      </group>
    </group>
  );
};

/**
 * 02B — 24/7 Danish AI Receptionist Core (Pulsating 3D Acoustic Sphere + Orbiting Rings)
 */
const AiReceptionistCoreWorld: React.FC<{ localFrame: number; accent: string }> = ({
  localFrame,
  accent,
}) => {
  const pulse = 1 + 0.08 * Math.sin(localFrame * 0.22);
  return (
    <group position={[0, 0.5, -1.2]}>
      <mesh scale={[pulse, pulse, pulse]} rotation={[localFrame * 0.015, localFrame * 0.025, 0]}>
        <icosahedronGeometry args={[1.35, 2]} />
        <meshStandardMaterial
          color={accent}
          wireframe
          emissive={accent}
          emissiveIntensity={0.65}
        />
      </mesh>
      <mesh rotation={[Math.PI / 3, localFrame * 0.03, 0]}>
        <torusGeometry args={[2.25, 0.04, 16, 80]} />
        <meshBasicMaterial color={accent} />
      </mesh>
      <mesh rotation={[-Math.PI / 4, -localFrame * 0.02, Math.PI / 6]}>
        <torusGeometry args={[2.85, 0.025, 16, 80]} />
        <meshBasicMaterial color="#94A3B8" transparent opacity={0.6} />
      </mesh>
    </group>
  );
};

/**
 * 03A — 40-Minute Dead-End Highway Spline Flythrough
 */
const WastedDriveWorld: React.FC<{ localFrame: number }> = ({ localFrame }) => {
  const curve = useMemo(
    () =>
      new THREE.CatmullRomCurve3([
        new THREE.Vector3(-6, -1.6, 5),
        new THREE.Vector3(-2, -1.6, 1),
        new THREE.Vector3(2.5, -1.6, -2.5),
        new THREE.Vector3(0.5, -1.6, -7),
        new THREE.Vector3(4.5, -1.6, -11),
      ]),
    [],
  );
  const tubeGeo = useMemo(() => new THREE.TubeGeometry(curve, 80, 0.09, 10, false), [curve]);
  const t = Math.min(0.98, (localFrame % 180) / 180);
  const markerPos = useMemo(() => curve.getPointAt(t), [curve, t]);

  return (
    <group>
      <mesh geometry={tubeGeo}>
        <meshBasicMaterial color="#D96B5A" />
      </mesh>
      {/* Moving 3D Van Beacon */}
      <mesh position={[markerPos.x, markerPos.y + 0.35, markerPos.z]}>
        <boxGeometry args={[0.7, 0.45, 1.2]} />
        <meshStandardMaterial color="#F4F6FA" emissive="#D4A853" emissiveIntensity={0.6} />
      </mesh>
      {/* Destination red mismatch monolith */}
      <mesh position={[4.5, -0.2, -11]}>
        <cylinderGeometry args={[0.9, 0.9, 3.2, 6]} />
        <meshStandardMaterial color="#C85A4B" emissive="#C85A4B" emissiveIntensity={0.45} />
      </mesh>
    </group>
  );
};

/**
 * 04A — 20:00 Cold-Blue Kitchen Burnout vs. 16:00 Warm-Brass Floating Quote Prism
 */
const KitchenVsSiteWorld: React.FC<{ localFrame: number; accent: string }> = ({
  localFrame,
  accent,
}) => {
  return (
    <group>
      {/* Left: Cold-blue burnout stack */}
      <group position={[-3.2, -0.4, -1.8]} rotation={[0.1, 0.3, 0]}>
        {[0, 0.38, 0.76, 1.14].map((y, i) => (
          <mesh key={i} position={[Math.sin(i * 2) * 0.15, y - 0.8, 0]} rotation={[0, i * 0.18, 0]}>
            <boxGeometry args={[2.1, 0.14, 1.5]} />
            <meshStandardMaterial color="#1E293B" emissive="#3B82F6" emissiveIntensity={0.18} />
          </mesh>
        ))}
      </group>
      {/* Right: Warm-brass levitating glass quote monolith */}
      <group
        position={[3.1, 0.5 + Math.sin(localFrame * 0.08) * 0.18, -1.4]}
        rotation={[0.05, -0.3 + localFrame * 0.01, 0]}
      >
        <mesh>
          <boxGeometry args={[2.2, 3.0, 0.14]} />
          <meshPhysicalMaterial
            color="#171C26"
            metalness={0.5}
            roughness={0.15}
            clearcoat={1}
            emissive={accent}
            emissiveIntensity={0.25}
          />
        </mesh>
      </group>
    </group>
  );
};

/**
 * 05 — Orbiting Job-Site Photo Slabs + 5 Glowing 3D Stars
 */
const GbpPhotoMonolithWorld: React.FC<{ localFrame: number; accent: string }> = ({
  localFrame,
  accent,
}) => {
  return (
    <group position={[0, 0.3, -1.5]}>
      {/* Central GBP Monolith */}
      <mesh rotation={[0, localFrame * 0.01, 0]}>
        <boxGeometry args={[2.4, 3.3, 0.25]} />
        <meshPhysicalMaterial color="#141822" metalness={0.6} roughness={0.2} clearcoat={1} />
      </mesh>
      {/* 5 Glowing 3D Star Octahedrons across top */}
      {[-1.6, -0.8, 0, 0.8, 1.6].map((x, idx) => {
        const lit = localFrame > 14 + idx * 8;
        return (
          <mesh
            key={idx}
            position={[x, 2.35, 0.4]}
            rotation={[0, localFrame * 0.04 + idx, 0]}
            scale={lit ? 1 : 0.4}
          >
            <octahedronGeometry args={[0.26, 0]} />
            <meshStandardMaterial
              color={lit ? accent : '#374151'}
              emissive={lit ? accent : '#000000'}
              emissiveIntensity={lit ? 0.9 : 0}
            />
          </mesh>
        );
      })}
      {/* 3 Orbiting Project Photo Slabs */}
      {[0, 1, 2].map((i) => {
        const angle = localFrame * 0.03 + (i * Math.PI * 2) / 3;
        const radius = interpolate(localFrame, [0, 50], [4.2, 2.3], {
          extrapolateLeft: 'clamp',
          extrapolateRight: 'clamp',
        });
        return (
          <mesh
            key={i}
            position={[Math.cos(angle) * radius, Math.sin(angle * 0.5) * 0.8, Math.sin(angle) * radius]}
            rotation={[0, -angle, 0]}
          >
            <boxGeometry args={[1.4, 1.0, 0.08]} />
            <meshStandardMaterial color="#1F2937" emissive={accent} emissiveIntensity={0.2} />
          </mesh>
        );
      })}
    </group>
  );
};

/**
 * 06 — 7 Chaotic Spinning App Shards Imploding into ONE Calm Obsidian AI Cube
 */
const KillBloatImplodeWorld: React.FC<{ localFrame: number; accent: string }> = ({
  localFrame,
  accent,
}) => {
  const collapse = interpolate(localFrame, [24, 64], [1, 0], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });
  return (
    <group position={[0, 0.4, -1.5]}>
      {[0, 1, 2, 3, 4, 5, 6].map((i) => {
        const a = (i / 7) * Math.PI * 2 + localFrame * 0.035;
        const r = 3.8 * collapse;
        return (
          <mesh
            key={i}
            position={[Math.cos(a) * r, Math.sin(a * 1.3) * 1.6 * collapse, Math.sin(a) * r]}
            rotation={[localFrame * 0.04 + i, localFrame * 0.03, i]}
            scale={0.35 + collapse * 0.7}
          >
            <boxGeometry args={[1.1, 0.75, 0.1]} />
            <meshStandardMaterial color="#334155" transparent opacity={0.3 + collapse * 0.6} />
          </mesh>
        );
      })}
      {/* Single Calm Obsidian AI Core */}
      <mesh
        scale={1.3 - collapse * 0.6}
        rotation={[localFrame * 0.012, localFrame * 0.018, 0]}
      >
        <boxGeometry args={[1.8, 1.8, 1.8]} />
        <meshPhysicalMaterial
          color="#0F131B"
          metalness={0.8}
          roughness={0.15}
          clearcoat={1}
          emissive={accent}
          emissiveIntensity={0.35 * (1 - collapse)}
        />
      </mesh>
    </group>
  );
};

/**
 * 07 — Iman Gadzhi 2026 Mechanical 7-Segment Vault Dial + Illuminated CTA Pedestal
 */
const CtaVaultDialWorld: React.FC<{ localFrame: number; accent: string }> = ({
  localFrame,
  accent,
}) => {
  return (
    <group position={[0, 0.4, -1.8]} rotation={[0.15, 0, 0]}>
      {/* Outer dashed-feel segmented ring */}
      <mesh rotation={[0, 0, localFrame * 0.012]}>
        <torusGeometry args={[2.8, 0.06, 12, 56]} />
        <meshStandardMaterial color={accent} emissive={accent} emissiveIntensity={0.5} />
      </mesh>
      <mesh rotation={[0, 0, -localFrame * 0.02]}>
        <torusGeometry args={[2.1, 0.12, 16, 7]} />
        <meshPhysicalMaterial color="#161B26" metalness={0.8} roughness={0.2} />
      </mesh>
      <mesh rotation={[0, 0, localFrame * 0.03]}>
        <torusGeometry args={[1.2, 0.04, 12, 48]} />
        <meshBasicMaterial color="#F4F6FA" transparent opacity={0.75} />
      </mesh>
    </group>
  );
};

export const Iman3DWorldLayer: React.FC<{
  worldId: WorldSceneId;
  localFrame: number;
  cam: NullCameraState;
  accent?: string;
}> = ({ worldId, localFrame, cam, accent = '#D4A853' }) => {
  const { width, height } = useVideoConfig();

  return (
    <ThreeCanvas
      width={width}
      height={height}
      camera={{ fov: 46, near: 0.1, far: 120, position: cam.pos }}
      style={{ position: 'absolute', inset: 0 }}
    >
      <CameraSync cam={cam} />
      <ArchitecturalFloorAndLights
        accent={worldId === 'wasted_drive_highway' ? '#D96B5A' : accent}
        secondary={worldId === 'kitchen_vs_site' ? '#3B82F6' : '#3B6EA5'}
      />
      {worldId === 'google_visibility' && (
        <GoogleVisibilityWorld localFrame={localFrame} accent={accent} />
      )}
      {worldId === 'missed_calls_clock' && (
        <MissedCallsClockWorld localFrame={localFrame} accent={accent} />
      )}
      {worldId === 'ai_receptionist_core' && (
        <AiReceptionistCoreWorld localFrame={localFrame} accent={accent} />
      )}
      {worldId === 'wasted_drive_highway' && <WastedDriveWorld localFrame={localFrame} />}
      {worldId === 'kitchen_vs_site' && (
        <KitchenVsSiteWorld localFrame={localFrame} accent={accent} />
      )}
      {worldId === 'gbp_photo_monolith' && (
        <GbpPhotoMonolithWorld localFrame={localFrame} accent={accent} />
      )}
      {worldId === 'kill_bloat_implode' && (
        <KillBloatImplodeWorld localFrame={localFrame} accent={accent} />
      )}
      {worldId === 'cta_vault_dial' && (
        <CtaVaultDialWorld localFrame={localFrame} accent={accent} />
      )}
    </ThreeCanvas>
  );
};
