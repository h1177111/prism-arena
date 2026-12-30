import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import {
  ALL_COMBATANT_POSES,
  buildPosePreviewInput,
  computeCombatantPose,
  computeRigHeadEyeWorldPos,
  type CombatantPoseId,
} from '../game/animations.ts';
import { buildCombatantRig, disposeObject3D, type CombatantRig } from '../game/models.ts';
import {
  HEAD_HITBOX_HALF_EXTENT,
  computeAuthoritativeHeadPos,
} from '../shared/arena.ts';
import { OPERATOR_LIST, OPERATORS, type OperatorId } from '../shared/operators.ts';
import type { TeamId } from '../shared/types.ts';
import { OperatorEmblem } from './OperatorEmblem.tsx';

interface PoseDebugViewerModalProps {
  initialOperatorId?: OperatorId;
  onClose: () => void;
}

export const PoseDebugViewerModal: React.FC<PoseDebugViewerModalProps> = ({
  initialOperatorId = 'cinder',
  onClose,
}) => {
  const canvasHostRef = useRef<HTMLDivElement | null>(null);
  const [operatorId, setOperatorId] = useState<OperatorId>(initialOperatorId);
  const [poseId, setPoseId] = useState<CombatantPoseId>('idle');
  const [team, setTeam] = useState<TeamId>('cobalt');
  const [lean, setLean] = useState(0);
  const [showHitboxes, setShowHitboxes] = useState(true);
  const [autoRotate, setAutoRotate] = useState(true);
  const [parityCm, setParityCm] = useState(0);

  const stateRef = useRef({ poseId, lean, showHitboxes, autoRotate });
  stateRef.current = { poseId, lean, showHitboxes, autoRotate };

  useEffect(() => {
    const host = canvasHostRef.current;
    if (!host) return;

    const width = Math.max(320, host.clientWidth || 520);
    const height = Math.max(320, host.clientHeight || 420);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x090f1d);

    const camera = new THREE.PerspectiveCamera(42, width / height, 0.1, 30);
    camera.position.set(0, 1.35, 3.4);
    camera.lookAt(0, 0.95, 0);

    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(width, height);
    host.appendChild(renderer.domElement);

    const hemi = new THREE.HemisphereLight(0xdbeafe, 0x1e293b, 1.3);
    scene.add(hemi);
    const key = new THREE.DirectionalLight(0xfffbeb, 1.6);
    key.position.set(3, 5, 4);
    scene.add(key);

    const grid = new THREE.GridHelper(6, 12, 0x38bdf8, 0x1e293b);
    scene.add(grid);

    const op = OPERATORS[operatorId];
    const rig: CombatantRig = buildCombatantRig(team, op.archetype, operatorId);
    scene.add(rig.root);

    // Wireframe server-authoritative head hitbox + 1P eye marker
    const headBoxGeo = new THREE.BoxGeometry(
      HEAD_HITBOX_HALF_EXTENT * 2,
      HEAD_HITBOX_HALF_EXTENT * 2,
      HEAD_HITBOX_HALF_EXTENT * 2
    );
    const headBoxMat = new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      wireframe: true,
    });
    const headHitboxMesh = new THREE.Mesh(headBoxGeo, headBoxMat);
    scene.add(headHitboxMesh);

    const eyeMarkerGeo = new THREE.SphereGeometry(0.035, 10, 10);
    const eyeMarkerMat = new THREE.MeshBasicMaterial({ color: 0xfacc15 });
    const eyeMarkerMesh = new THREE.Mesh(eyeMarkerGeo, eyeMarkerMat);
    scene.add(eyeMarkerMesh);

    let rafId = 0;
    let angle = Math.PI + 0.26;
    let lastT = performance.now();

    const tick = (now: number) => {
      const dt = Math.min(0.05, (now - lastT) / 1000);
      lastT = now;
      const cur = stateRef.current;

      if (cur.autoRotate) {
        angle += dt * 0.55;
      }

      const timeSec = now * 0.001;
      const input = buildPosePreviewInput(cur.poseId, timeSec, cur.lean);
      const pose = computeCombatantPose(input);

      rig.root.rotation.set(0, angle, 0);
      rig.root.scale.set(pose.scaleX, pose.scaleY, pose.scaleZ);
      rig.bodyPivot.rotation.set(cur.poseId === 'death' ? pose.koPitch : pose.bodyPitch, 0, pose.koRoll);
      rig.bodyPivot.position.y = pose.koDropY + pose.bodyOffsetY + pose.bobY + pose.pelvisDropY;
      rig.legL.rotation.x = pose.legLRotX;
      rig.legR.rotation.x = pose.legRRotX;
      rig.shinL.rotation.x = -pose.kneeLRotX;
      rig.shinR.rotation.x = -pose.kneeRRotX;
      rig.torso.position.x = pose.torsoOffsetX;
      rig.torso.position.y = 0.86 + pose.torsoOffsetY;
      rig.torso.rotation.set(pose.torsoLean, pose.torsoTwist, pose.torsoRoll);
      rig.head.rotation.set(pose.headPitch, pose.headYaw, 0);
      rig.armL.rotation.set(pose.armLRotX, pose.armLRotY, pose.armLRotZ);
      rig.armR.rotation.set(pose.armRRotX, pose.armRRotY, pose.armRRotZ);
      rig.weaponGroup.visible = !pose.weaponHolstered;
      rig.weaponGroup.position.z = -0.32 + pose.weaponRecoilZ;

      const authHead = computeAuthoritativeHeadPos(
        0,
        0,
        0,
        angle,
        input.lean ?? 0,
        Boolean(input.crouching),
        Boolean(input.prone),
        []
      );
      const rigEye = computeRigHeadEyeWorldPos(pose, 0, 0, 0, angle);
      const deltaM = Math.hypot(
        rigEye.x - authHead.x,
        rigEye.y - authHead.y,
        rigEye.z - authHead.z
      );

      headHitboxMesh.visible = cur.showHitboxes && cur.poseId !== 'death';
      eyeMarkerMesh.visible = cur.showHitboxes && cur.poseId !== 'death';
      headHitboxMesh.position.set(authHead.x, authHead.y, authHead.z);
      eyeMarkerMesh.position.set(rigEye.x, rigEye.y, rigEye.z);

      if (Math.floor(now / 150) !== Math.floor((now - dt * 1000) / 150)) {
        setParityCm(Number((deltaM * 100).toFixed(2)));
      }

      renderer.render(scene, camera);
      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);

    return () => {
      cancelAnimationFrame(rafId);
      disposeObject3D(rig.root);
      headBoxGeo.dispose();
      headBoxMat.dispose();
      eyeMarkerGeo.dispose();
      eyeMarkerMat.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === host) {
        host.removeChild(renderer.domElement);
      }
    };
  }, [operatorId, team]);

  const op = OPERATORS[operatorId];

  return (
    <div
      data-testid="pose-debug-viewer"
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#060911]/92 p-4 anim-modal-backdrop"
    >
      <div className="w-full max-w-5xl max-h-[92vh] overflow-y-auto sci-panel sci-chamfer sci-grid-bg sci-corner-brackets p-4 sm:p-5 space-y-4 anim-modal-card">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-sky-500/25 pb-3">
          <div className="flex items-center gap-2.5">
            <OperatorEmblem operatorId={operatorId} size={32} />
            <div>
              <div className="text-[10px] font-mono-num uppercase tracking-widest text-sky-300">
                Phase 7 Dev Tool · 3P Rig & Hitbox Parity Viewer
              </div>
              <h2 className="text-lg sm:text-xl font-display font-bold text-slate-100">
                {op.codename} ({op.archetype.toUpperCase()}) · Pose: {poseId.replace('_', ' ').toUpperCase()}
              </h2>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <span
              className={`px-2.5 py-1 text-[11px] font-mono-num font-bold border ${
                parityCm <= 2.0
                  ? 'border-emerald-400/75 bg-emerald-950/60 text-emerald-200'
                  : 'border-amber-400/75 bg-amber-950/60 text-amber-200'
              }`}
            >
              1P/3P Eye Parity Δ: {parityCm.toFixed(2)} cm
            </span>
            <button
              type="button"
              onClick={onClose}
              className="px-3 py-1 text-xs font-mono-num text-slate-200 border border-slate-600 bg-[#0d1424] hover:border-sky-400 sci-chamfer-sm cursor-pointer"
            >
              Close
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          {/* 3D Turntable Viewport */}
          <div className="lg:col-span-7 flex flex-col gap-2">
            <div
              ref={canvasHostRef}
              className="w-full h-[360px] sm:h-[420px] rounded border border-slate-700/80 overflow-hidden bg-[#090f1d]"
            />
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-mono-num">
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setTeam('cobalt')}
                  className={`px-2.5 py-1 border cursor-pointer ${
                    team === 'cobalt'
                      ? 'border-sky-400 bg-sky-500/20 text-sky-200'
                      : 'border-slate-700 bg-slate-900 text-slate-400'
                  }`}
                >
                  Blue Team
                </button>
                <button
                  type="button"
                  onClick={() => setTeam('crimson')}
                  className={`px-2.5 py-1 border cursor-pointer ${
                    team === 'crimson'
                      ? 'border-amber-400 bg-amber-400/20 text-amber-200'
                      : 'border-slate-700 bg-slate-900 text-slate-400'
                  }`}
                >
                  Yellow Team
                </button>
                <button
                  type="button"
                  onClick={() => setShowHitboxes((v) => !v)}
                  className={`px-2.5 py-1 border cursor-pointer ${
                    showHitboxes
                      ? 'border-emerald-400 bg-emerald-500/20 text-emerald-200'
                      : 'border-slate-700 bg-slate-900 text-slate-400'
                  }`}
                >
                  Hitbox Wireframe
                </button>
                <button
                  type="button"
                  onClick={() => setAutoRotate((v) => !v)}
                  className={`px-2.5 py-1 border cursor-pointer ${
                    autoRotate
                      ? 'border-sky-400 bg-sky-500/20 text-sky-200'
                      : 'border-slate-700 bg-slate-900 text-slate-400'
                  }`}
                >
                  Turntable
                </button>
              </div>
              <label className="flex items-center gap-2 text-slate-300">
                <span>Lean {lean.toFixed(2)}</span>
                <input
                  type="range"
                  min={-1}
                  max={1}
                  step={0.05}
                  value={lean}
                  onChange={(e) => setLean(Number(e.target.value))}
                  className="w-28 accent-sky-400"
                />
              </label>
            </div>
          </div>

          {/* Right Controls: 22 Poses & 20 Operators */}
          <div className="lg:col-span-5 space-y-3">
            <div>
              <div className="text-[10px] font-mono-num uppercase text-slate-400 mb-1.5">
                3P Poses ({ALL_COMBATANT_POSES.length})
              </div>
              <div className="grid grid-cols-3 gap-1">
                {ALL_COMBATANT_POSES.map((pid) => (
                  <button
                    key={pid}
                    type="button"
                    onClick={() => setPoseId(pid)}
                    className={`px-2 py-1 text-[10px] font-mono-num uppercase border cursor-pointer truncate ${
                      poseId === pid
                        ? 'border-amber-400 bg-amber-400/20 text-amber-200 font-bold'
                        : 'border-slate-700 bg-[#0d1424] text-slate-300 hover:border-sky-400/60'
                    }`}
                  >
                    {pid.replace('_', ' ')}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <div className="text-[10px] font-mono-num uppercase text-slate-400 mb-1.5">
                Operator Silhouette ({OPERATOR_LIST.length})
              </div>
              <div className="grid grid-cols-2 gap-1 max-h-[190px] overflow-y-auto pr-0.5">
                {OPERATOR_LIST.map((o) => (
                  <button
                    key={o.id}
                    type="button"
                    onClick={() => setOperatorId(o.id)}
                    className={`px-2 py-1 flex items-center gap-1.5 text-left border cursor-pointer ${
                      operatorId === o.id
                        ? 'border-sky-400 bg-sky-500/20 text-sky-100'
                        : 'border-slate-700 bg-[#0d1424] text-slate-300 hover:border-slate-500'
                    }`}
                  >
                    <OperatorEmblem operatorId={o.id} size={18} />
                    <span className="text-[11px] font-display font-bold truncate">{o.codename}</span>
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
