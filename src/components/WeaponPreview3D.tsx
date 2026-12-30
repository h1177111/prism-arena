import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import type { WeaponAttachments } from '../shared/gunplay.ts';
import type { TeamId, WeaponId } from '../shared/types.ts';
import {
  TEAM_COLORS,
  disposeObject3D,
  loadWeaponShowcaseTemplate,
} from '../game/models.ts';
import { WeaponSilhouetteSvg } from './TacticalIcons.tsx';

interface WeaponPreview3DProps {
  weaponId: WeaponId;
  attachments: WeaponAttachments;
  team?: TeamId;
  className?: string;
}

function buildProceduralWeaponFallback(weaponId: WeaponId, accentHex: number): THREE.Group {
  const g = new THREE.Group();
  const darkMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.45, metalness: 0.7 });
  const steelMat = new THREE.MeshStandardMaterial({ color: 0x475569, roughness: 0.28, metalness: 0.85 });
  const glowMat = new THREE.MeshStandardMaterial({
    color: accentHex,
    emissive: accentHex,
    emissiveIntensity: 1.2,
    roughness: 0.2,
    metalness: 0.3,
  });

  const bodyLen = weaponId === 'rail' ? 0.85 : weaponId === 'scatter' ? 0.62 : 0.68;
  const receiver = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.12, bodyLen), darkMat);
  g.add(receiver);

  const barrel = new THREE.Mesh(
    new THREE.CylinderGeometry(0.018, 0.022, bodyLen * 0.55, 10),
    steelMat
  );
  barrel.rotation.x = Math.PI / 2;
  barrel.position.set(0, 0.025, -bodyLen * 0.62);
  g.add(barrel);

  const stock = new THREE.Mesh(new THREE.BoxGeometry(0.065, 0.11, 0.26), darkMat);
  stock.position.set(0, -0.01, bodyLen * 0.56);
  g.add(stock);

  const grip = new THREE.Mesh(new THREE.BoxGeometry(0.045, 0.14, 0.065), darkMat);
  grip.position.set(0, -0.1, 0.14);
  grip.rotation.x = 0.28;
  g.add(grip);

  const mag = new THREE.Mesh(new THREE.BoxGeometry(0.048, 0.18, 0.07), steelMat);
  mag.position.set(0, -0.13, -0.06);
  mag.rotation.x = -0.16;
  g.add(mag);

  const strip = new THREE.Mesh(new THREE.BoxGeometry(0.086, 0.014, bodyLen * 0.6), glowMat);
  strip.position.set(0, 0.02, -0.04);
  g.add(strip);

  return g;
}

function buildAttachmentMeshes(
  attachments: WeaponAttachments,
  accentHex: number
): THREE.Group {
  const group = new THREE.Group();
  const housingMat = new THREE.MeshStandardMaterial({
    color: 0x0f172a,
    roughness: 0.36,
    metalness: 0.82,
  });
  const alloyMat = new THREE.MeshStandardMaterial({
    color: 0x64748b,
    roughness: 0.24,
    metalness: 0.9,
  });
  const lensMat = new THREE.MeshStandardMaterial({
    color: accentHex,
    emissive: accentHex,
    emissiveIntensity: 1.4,
    roughness: 0.12,
    metalness: 0.2,
  });

  // Sight mounted on top Picatinny rail (local y = +0.09, z = -0.02)
  if (attachments.sight !== 'iron') {
    const sightGroup = new THREE.Group();
    sightGroup.position.set(0, 0.095, -0.02);
    const mount = new THREE.Mesh(new THREE.BoxGeometry(0.052, 0.022, 0.11), housingMat);
    sightGroup.add(mount);

    if (attachments.sight === 'reflex') {
      const frame = new THREE.Mesh(new THREE.TorusGeometry(0.03, 0.0055, 8, 20), alloyMat);
      frame.position.set(0, 0.038, 0);
      const dot = new THREE.Mesh(new THREE.SphereGeometry(0.005, 8, 8), lensMat);
      dot.position.set(0, 0.038, 0);
      sightGroup.add(frame, dot);
    } else if (attachments.sight === 'holo') {
      const hood = new THREE.Mesh(new THREE.BoxGeometry(0.064, 0.058, 0.095), housingMat);
      hood.position.set(0, 0.038, 0);
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.017, 0.003, 8, 18), lensMat);
      ring.position.set(0, 0.038, 0.049);
      sightGroup.add(hood, ring);
    } else if (attachments.sight === 'chevron') {
      const tube = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.028, 0.13, 14), housingMat);
      tube.rotation.x = Math.PI / 2;
      tube.position.set(0, 0.04, -0.01);
      const lens = new THREE.Mesh(new THREE.CircleGeometry(0.022, 14), lensMat);
      lens.position.set(0, 0.04, 0.056);
      sightGroup.add(tube, lens);
    } else if (attachments.sight === 'optic_2x') {
      const scopeTube = new THREE.Mesh(new THREE.CylinderGeometry(0.034, 0.026, 0.22, 16), housingMat);
      scopeTube.rotation.x = Math.PI / 2;
      scopeTube.position.set(0, 0.046, -0.02);
      const bell = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.034, 0.05, 16), alloyMat);
      bell.rotation.x = Math.PI / 2;
      bell.position.set(0, 0.046, -0.14);
      const turret = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.025, 10), alloyMat);
      turret.position.set(0, 0.082, -0.02);
      const lens = new THREE.Mesh(new THREE.CircleGeometry(0.031, 16), lensMat);
      lens.position.set(0, 0.046, -0.166);
      lens.rotation.y = Math.PI;
      sightGroup.add(scopeTube, bell, turret, lens);
    }
    group.add(sightGroup);
  }

  // Barrel attachment at muzzle tip (local y = +0.024, z = -0.49)
  if (attachments.barrel !== 'standard') {
    const muzzleGroup = new THREE.Group();
    muzzleGroup.position.set(0, 0.024, -0.49);
    if (attachments.barrel === 'suppressor') {
      const can = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.028, 0.22, 14), housingMat);
      can.rotation.x = Math.PI / 2;
      can.position.z = -0.11;
      const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.032, 0.025, 14), lensMat);
      collar.rotation.x = Math.PI / 2;
      collar.position.z = -0.01;
      muzzleGroup.add(can, collar);
    } else if (attachments.barrel === 'compensator') {
      const comp = new THREE.Mesh(new THREE.BoxGeometry(0.042, 0.042, 0.11), alloyMat);
      comp.position.z = -0.055;
      const ring = new THREE.Mesh(new THREE.BoxGeometry(0.046, 0.014, 0.02), lensMat);
      ring.position.z = -0.02;
      muzzleGroup.add(comp, ring);
    } else if (attachments.barrel === 'muzzle_brake') {
      const brake = new THREE.Mesh(new THREE.BoxGeometry(0.054, 0.04, 0.095), alloyMat);
      brake.position.z = -0.048;
      const baffle = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.028, 0.022), housingMat);
      baffle.position.z = -0.075;
      muzzleGroup.add(brake, baffle);
    }
    group.add(muzzleGroup);
  }

  // Underbarrel Grip (local y = -0.065, z = -0.24)
  if (attachments.grip !== 'none') {
    const gripGroup = new THREE.Group();
    gripGroup.position.set(0, -0.068, -0.23);
    const rail = new THREE.Mesh(new THREE.BoxGeometry(0.042, 0.018, 0.11), alloyMat);
    gripGroup.add(rail);
    if (attachments.grip === 'vertical') {
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.02, 0.125, 10), housingMat);
      post.position.set(0, -0.07, 0);
      const band = new THREE.Mesh(new THREE.CylinderGeometry(0.021, 0.021, 0.016, 10), lensMat);
      band.position.set(0, -0.04, 0);
      gripGroup.add(post, band);
    } else if (attachments.grip === 'angled') {
      const angled = new THREE.Mesh(new THREE.BoxGeometry(0.036, 0.044, 0.13), housingMat);
      angled.position.set(0, -0.032, -0.01);
      angled.rotation.x = 0.42;
      const accent = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.012, 0.05), lensMat);
      accent.position.set(0, -0.015, 0.02);
      gripGroup.add(angled, accent);
    }
    group.add(gripGroup);
  }

  return group;
}

export const WeaponPreview3D: React.FC<WeaponPreview3DProps> = ({
  weaponId,
  attachments,
  team = 'cobalt',
  className = '',
}) => {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const [webglFailed, setWebglFailed] = useState(false);

  const attachRootRef = useRef<THREE.Group | null>(null);
  const draggingRef = useRef(false);
  const lastPtrRef = useRef({ x: 0, y: 0 });
  const targetRotRef = useRef({ yaw: -Math.PI / 2 + 0.28, pitch: 0.08 });

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    } catch {
      setWebglFailed(true);
      return;
    }

    const width = Math.max(240, host.clientWidth || 440);
    const height = Math.max(150, host.clientHeight || 240);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(width, height);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.2;
    host.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(34, width / height, 0.05, 20);
    camera.position.set(0, 0.14, 1.52);
    camera.lookAt(0, 0.02, 0);

    // Clean studio 3-point lighting (neutral key, cyan rim, amber accent)
    const hemi = new THREE.HemisphereLight(0xe2e8f0, 0x0f172a, 1.15);
    const key = new THREE.DirectionalLight(0xffffff, 1.9);
    key.position.set(2.2, 3.0, 2.8);
    const cyanRim = new THREE.PointLight(0x38bdf8, 8, 8, 1.5);
    cyanRim.position.set(-2.0, 0.9, -1.6);
    const amberRim = new THREE.PointLight(0xfacc15, 6.5, 8, 1.5);
    amberRim.position.set(2.1, -0.4, -1.2);
    scene.add(hemi, key, cyanRim, amberRim);

    // Subtle studio turntable ring beneath weapon
    const ringGeo = new THREE.RingGeometry(0.42, 0.445, 48);
    const ringMat = new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.24,
      side: THREE.DoubleSide,
    });
    const ring = new THREE.Mesh(ringGeo, ringMat);
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = -0.26;
    scene.add(ring);

    const pivot = new THREE.Group();
    pivot.rotation.y = targetRotRef.current.yaw;
    pivot.rotation.x = targetRotRef.current.pitch;
    scene.add(pivot);

    const accentHex = team === 'crimson' ? 0xfacc15 : TEAM_COLORS.cobalt.hex;
    const weaponHolder = new THREE.Group();
    pivot.add(weaponHolder);

    const fallback = buildProceduralWeaponFallback(weaponId, accentHex);
    weaponHolder.add(fallback);

    const attachRoot = new THREE.Group();
    pivot.add(attachRoot);
    attachRootRef.current = attachRoot;

    const initialAtt = buildAttachmentMeshes(attachments, accentHex);
    attachRoot.add(initialAtt);

    let disposed = false;
    void loadWeaponShowcaseTemplate(weaponId).then((tmpl) => {
      if (!tmpl || disposed) return;
      const cloned = tmpl.clone(true);
      // Normalize scale & center bounding box cleanly inside studio viewport
      const box = new THREE.Box3().setFromObject(cloned);
      const size = new THREE.Vector3();
      const center = new THREE.Vector3();
      box.getSize(size);
      box.getCenter(center);
      const maxDim = Math.max(0.001, size.x, size.y, size.z);
      const scale = 0.96 / maxDim;
      cloned.scale.setScalar(scale);
      cloned.position.set(-center.x * scale, -center.y * scale, -center.z * scale);

      fallback.visible = false;
      weaponHolder.add(cloned);
    });

    const resizeObserver = new ResizeObserver(() => {
      if (disposed) return;
      const w = Math.max(200, host.clientWidth || 440);
      const h = Math.max(140, host.clientHeight || 240);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    });
    resizeObserver.observe(host);

    let rafId = 0;
    let lastT = performance.now();
    const tick = (now: number) => {
      const dt = Math.min(0.05, (now - lastT) / 1000);
      lastT = now;

      const idleOffset = draggingRef.current ? 0 : Math.sin(now * 0.0009) * 0.08;
      pivot.rotation.y = THREE.MathUtils.damp(
        pivot.rotation.y,
        targetRotRef.current.yaw + idleOffset,
        10,
        dt
      );
      pivot.rotation.x = THREE.MathUtils.damp(
        pivot.rotation.x,
        targetRotRef.current.pitch,
        10,
        dt
      );
      pivot.position.y = Math.sin(now * 0.0016) * 0.014;

      renderer.render(scene, camera);
      rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);

    return () => {
      disposed = true;
      attachRootRef.current = null;
      cancelAnimationFrame(rafId);
      resizeObserver.disconnect();
      ringGeo.dispose();
      ringMat.dispose();
      disposeObject3D(pivot);
      renderer.dispose();
      if (renderer.domElement.parentNode === host) {
        host.removeChild(renderer.domElement);
      }
    };
    // Rebuild studio scene when weaponId or team changes; attachments update dynamically below
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [weaponId, team]);

  // Swap 3D attachment meshes live without rebuilding the WebGL context
  useEffect(() => {
    const attachRoot = attachRootRef.current;
    if (!attachRoot) return;
    while (attachRoot.children.length > 0) {
      const child = attachRoot.children[0]!;
      attachRoot.remove(child);
      disposeObject3D(child);
    }
    const accentHex = team === 'crimson' ? 0xfacc15 : TEAM_COLORS.cobalt.hex;
    attachRoot.add(buildAttachmentMeshes(attachments, accentHex));
  }, [attachments, team]);

  if (webglFailed) {
    return (
      <div className={`relative flex items-center justify-center ${className}`}>
        <WeaponSilhouetteSvg weapon={weaponId} className="w-64 h-20 text-slate-200" />
      </div>
    );
  }

  return (
    <div
      ref={hostRef}
      onPointerDown={(e) => {
        draggingRef.current = true;
        lastPtrRef.current = { x: e.clientX, y: e.clientY };
        e.currentTarget.setPointerCapture(e.pointerId);
      }}
      onPointerMove={(e) => {
        if (!draggingRef.current) return;
        const dx = e.clientX - lastPtrRef.current.x;
        const dy = e.clientY - lastPtrRef.current.y;
        lastPtrRef.current = { x: e.clientX, y: e.clientY };
        targetRotRef.current.yaw += dx * 0.011;
        targetRotRef.current.pitch = Math.max(
          -0.45,
          Math.min(0.45, targetRotRef.current.pitch + dy * 0.008)
        );
      }}
      onPointerUp={(e) => {
        draggingRef.current = false;
        if (e.currentTarget.hasPointerCapture(e.pointerId)) {
          e.currentTarget.releasePointerCapture(e.pointerId);
        }
      }}
      onPointerCancel={() => {
        draggingRef.current = false;
      }}
      className={`relative w-full h-full cursor-grab active:cursor-grabbing select-none ${className}`}
      title="Drag to rotate 3D weapon preview"
    >
      <span className="pointer-events-none absolute top-2 right-2 px-2 py-0.5 bg-[#080d18]/75 border border-slate-700/70 text-[9px] font-mono-num uppercase tracking-wider text-slate-400">
        ↻ Drag to Rotate
      </span>
    </div>
  );
};
