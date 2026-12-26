import React, { useEffect, useRef, useState } from 'react';
import { computeJoystickVector } from '../game/mobile.ts';

interface TouchControlsProps {
  reloading: boolean;
  gadgetCharges: number;
  gadgetCooldownSec: number;
  breachCharges: number;
  breachCooldownSec: number;
  crouching: boolean;
  prone: boolean;
  lean: number;
  rappelling: boolean;
  hasInteractPrompt: boolean;
  onMove: (right: number, forward: number, sprinting: boolean) => void;
  onLook: (dx: number, dy: number) => void;
  onFireChange: (firing: boolean) => void;
  onJumpStart: () => void;
  onJumpEnd: () => void;
  onReload: () => void;
  onGadget: () => void;
  onBreachCharge: () => void;
  onToggleCrouch: () => void;
  onToggleProne: () => void;
  onLeanChange: (dir: -1 | 0 | 1) => void;
  onInteractChange: (active: boolean) => void;
}

const MAX_STICK_RADIUS = 40;

function safeSetPointerCapture(el: HTMLElement, pointerId: number): void {
  try {
    el.setPointerCapture?.(pointerId);
  } catch {
    // Ignore when WebView or synthetic events lack an active OS pointer
  }
}

interface ActiveStick {
  pointerId: number;
  originX: number;
  originY: number;
  knobX: number;
  knobY: number;
  sprinting: boolean;
}

export const TouchControls: React.FC<TouchControlsProps> = React.memo(function TouchControls({
  reloading,
  gadgetCharges,
  gadgetCooldownSec,
  breachCharges,
  breachCooldownSec,
  crouching,
  prone,
  lean,
  rappelling,
  hasInteractPrompt,
  onMove,
  onLook,
  onFireChange,
  onJumpStart,
  onJumpEnd,
  onReload,
  onGadget,
  onBreachCharge,
  onToggleCrouch,
  onToggleProne,
  onLeanChange,
  onInteractChange,
}) {
  const [stick, setStick] = useState<ActiveStick | null>(null);
  const [firingActive, setFiringActive] = useState(false);
  const [jumpActive, setJumpActive] = useState(false);
  const [interactActive, setInteractActive] = useState(false);

  const stickRef = useRef<ActiveStick | null>(null);
  const lookRef = useRef<{ pointerId: number; x: number; y: number } | null>(null);
  const fireRef = useRef<{ pointerId: number; x: number; y: number } | null>(null);
  const jumpPointerRef = useRef<number | null>(null);
  const interactPointerRef = useRef<number | null>(null);

  useEffect(() => {
    const resetAll = () => {
      stickRef.current = null;
      lookRef.current = null;
      fireRef.current = null;
      jumpPointerRef.current = null;
      interactPointerRef.current = null;
      setStick(null);
      setFiringActive(false);
      setJumpActive(false);
      setInteractActive(false);
      onMove(0, 0, false);
      onFireChange(false);
      onJumpEnd();
      onInteractChange(false);
    };
    window.addEventListener('blur', resetAll);
    return () => {
      window.removeEventListener('blur', resetAll);
      resetAll();
    };
  }, [onFireChange, onInteractChange, onJumpEnd, onMove]);

  const handleStickDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (stickRef.current !== null) return;
    e.preventDefault();
    e.stopPropagation();
    safeSetPointerCapture(e.currentTarget, e.pointerId);
    const next: ActiveStick = {
      pointerId: e.pointerId,
      originX: e.clientX,
      originY: e.clientY,
      knobX: 0,
      knobY: 0,
      sprinting: false,
    };
    stickRef.current = next;
    setStick(next);
    onMove(0, 0, false);
  };

  const handleStickMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const cur = stickRef.current;
    if (!cur || cur.pointerId !== e.pointerId) return;
    e.preventDefault();
    const sample = computeJoystickVector(
      e.clientX - cur.originX,
      e.clientY - cur.originY,
      MAX_STICK_RADIUS
    );
    const next: ActiveStick = {
      ...cur,
      knobX: sample.knobX,
      knobY: sample.knobY,
      sprinting: sample.sprinting,
    };
    stickRef.current = next;
    setStick(next);
    onMove(sample.moveRight, sample.moveForward, sample.sprinting);
  };

  const handleStickUp = (e: React.PointerEvent<HTMLDivElement>) => {
    const cur = stickRef.current;
    if (!cur || cur.pointerId !== e.pointerId) return;
    e.preventDefault();
    stickRef.current = null;
    setStick(null);
    onMove(0, 0, false);
  };

  const handleLookDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (lookRef.current !== null) return;
    e.preventDefault();
    safeSetPointerCapture(e.currentTarget, e.pointerId);
    lookRef.current = { pointerId: e.pointerId, x: e.clientX, y: e.clientY };
  };

  const handleLookMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const cur = lookRef.current;
    if (!cur || cur.pointerId !== e.pointerId) return;
    e.preventDefault();
    const dx = e.clientX - cur.x;
    const dy = e.clientY - cur.y;
    cur.x = e.clientX;
    cur.y = e.clientY;
    onLook(dx, dy);
  };

  const handleLookUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (lookRef.current?.pointerId === e.pointerId) {
      lookRef.current = null;
    }
  };

  const handleFireDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    e.preventDefault();
    e.stopPropagation();
    safeSetPointerCapture(e.currentTarget, e.pointerId);
    fireRef.current = { pointerId: e.pointerId, x: e.clientX, y: e.clientY };
    setFiringActive(true);
    onFireChange(true);
  };

  const handleFireMove = (e: React.PointerEvent<HTMLButtonElement>) => {
    const cur = fireRef.current;
    if (!cur || cur.pointerId !== e.pointerId) return;
    e.preventDefault();
    const dx = e.clientX - cur.x;
    const dy = e.clientY - cur.y;
    cur.x = e.clientX;
    cur.y = e.clientY;
    if (Math.abs(dx) > 0.25 || Math.abs(dy) > 0.25) {
      onLook(dx, dy);
    }
  };

  const handleFireUp = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (fireRef.current?.pointerId !== e.pointerId) return;
    e.preventDefault();
    e.stopPropagation();
    fireRef.current = null;
    setFiringActive(false);
    onFireChange(false);
  };

  const handleJumpDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    e.preventDefault();
    e.stopPropagation();
    safeSetPointerCapture(e.currentTarget, e.pointerId);
    jumpPointerRef.current = e.pointerId;
    setJumpActive(true);
    onJumpStart();
  };

  const handleJumpUp = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (jumpPointerRef.current !== e.pointerId) return;
    e.preventDefault();
    e.stopPropagation();
    jumpPointerRef.current = null;
    setJumpActive(false);
    onJumpEnd();
  };

  const handleInteractDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    e.preventDefault();
    e.stopPropagation();
    safeSetPointerCapture(e.currentTarget, e.pointerId);
    interactPointerRef.current = e.pointerId;
    setInteractActive(true);
    onInteractChange(true);
  };

  const handleInteractUp = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (interactPointerRef.current !== e.pointerId) return;
    e.preventDefault();
    e.stopPropagation();
    interactPointerRef.current = null;
    setInteractActive(false);
    onInteractChange(false);
  };

  const handleReloadDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    e.preventDefault();
    e.stopPropagation();
    onReload();
  };

  const handleGadgetDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    e.preventDefault();
    e.stopPropagation();
    onGadget();
  };

  const handleBreachDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    e.preventDefault();
    e.stopPropagation();
    onBreachCharge();
  };

  const handleCrouchDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    e.preventDefault();
    e.stopPropagation();
    onToggleCrouch();
  };

  const handleProneDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    e.preventDefault();
    e.stopPropagation();
    onToggleProne();
  };

  const handlePeekDown = (dir: -1 | 1) => (e: React.PointerEvent<HTMLButtonElement>) => {
    e.preventDefault();
    e.stopPropagation();
    onLeanChange(dir);
  };

  return (
    <div
      data-testid="touch-controls"
      className="fixed inset-0 z-10 pointer-events-none select-none touch-none"
    >
      {/* Left Movement Capture Zone (sits cleanly above bottom vitality card) */}
      <div
        data-testid="touch-move-zone"
        onPointerDown={handleStickDown}
        onPointerMove={handleStickMove}
        onPointerUp={handleStickUp}
        onPointerCancel={handleStickUp}
        className="fixed left-0 top-24 bottom-[86px] w-[42%] pointer-events-auto touch-none"
      />

      {/* Right Camera Look Capture Zone */}
      <div
        data-testid="touch-look-zone"
        onPointerDown={handleLookDown}
        onPointerMove={handleLookMove}
        onPointerUp={handleLookUp}
        onPointerCancel={handleLookUp}
        className="fixed right-0 top-16 bottom-[86px] w-[58%] pointer-events-auto touch-none"
      />

      {/* Left Virtual Analog Thumbstick Visual */}
      <div
        className={`fixed z-15 pointer-events-none rounded-full border-2 flex items-center justify-center transition-colors ${
          stick
            ? stick.sprinting
              ? 'border-amber-400/90 bg-[#0b101b]/75'
              : 'border-cyan-400/80 bg-[#0b101b]/75'
            : 'left-4 bottom-[106px] sm:left-6 border-slate-500/60 bg-[#0b101b]/60'
        }`}
        style={
          stick
            ? {
                width: 88,
                height: 88,
                left: stick.originX - 44,
                top: stick.originY - 44,
              }
            : {
                width: 88,
                height: 88,
              }
        }
      >
        <div
          className={`w-10 h-10 rounded-full border transition-colors flex items-center justify-center ${
            stick
              ? stick.sprinting
                ? 'bg-amber-400/35 border-amber-300'
                : 'bg-cyan-400/35 border-cyan-300'
              : 'bg-slate-700/60 border-slate-400/70'
          }`}
          style={{
            transform: stick
              ? `translate3d(${stick.knobX.toFixed(1)}px, ${stick.knobY.toFixed(1)}px, 0)`
              : 'translate3d(0, 0, 0)',
          }}
        >
          <span className="text-[9px] font-mono-num uppercase tracking-wider text-slate-200/90">
            {stick?.sprinting ? 'RUN' : 'MOVE'}
          </span>
        </div>
      </div>

      {/* Right Thumb Action Cluster */}
      <button
        type="button"
        tabIndex={-1}
        aria-label="Peek Left"
        data-testid="touch-peek-left"
        onPointerDown={handlePeekDown(-1)}
        className={`fixed z-20 right-[74px] bottom-[274px] sm:right-[86px] w-11 h-9 rounded-full border flex items-center justify-center text-[9px] font-display font-bold tracking-wider pointer-events-auto touch-none active:scale-95 transition-colors ${
          lean < -0.2
            ? 'border-cyan-300 bg-cyan-500/35 text-cyan-100'
            : 'border-slate-500/75 bg-[#0b101b]/78 text-slate-200'
        }`}
      >
        PK-L
      </button>

      <button
        type="button"
        tabIndex={-1}
        aria-label="Peek Right"
        data-testid="touch-peek-right"
        onPointerDown={handlePeekDown(1)}
        className={`fixed z-20 right-4 bottom-[294px] sm:right-6 w-11 h-9 rounded-full border flex items-center justify-center text-[9px] font-display font-bold tracking-wider pointer-events-auto touch-none active:scale-95 transition-colors ${
          lean > 0.2
            ? 'border-amber-300 bg-amber-500/35 text-amber-100'
            : 'border-slate-500/75 bg-[#0b101b]/78 text-slate-200'
        }`}
      >
        PK-R
      </button>

      <button
        type="button"
        tabIndex={-1}
        aria-label="Use Gadget"
        onPointerDown={handleGadgetDown}
        className={`fixed z-20 right-4 bottom-[236px] sm:right-6 w-12 h-12 rounded-full border-2 flex flex-col items-center justify-center text-[9px] font-display font-bold tracking-wider pointer-events-auto touch-none active:scale-95 transition-colors ${
          gadgetCharges > 0 && gadgetCooldownSec <= 0
            ? 'border-cyan-400/85 bg-[#0d1928]/85 text-cyan-200'
            : 'border-slate-600/75 bg-[#0b101b]/75 text-slate-400'
        }`}
      >
        <span>TECH</span>
        <span className="text-[8px] font-mono-num leading-none">
          {gadgetCooldownSec > 0 ? `${gadgetCooldownSec}s` : `${gadgetCharges}`}
        </span>
      </button>

      <button
        type="button"
        tabIndex={-1}
        aria-label="Breach Charge"
        onPointerDown={handleBreachDown}
        className={`fixed z-20 right-[74px] bottom-[220px] sm:right-[86px] w-11 h-11 rounded-full border-2 flex flex-col items-center justify-center text-[8px] font-display font-bold tracking-wider pointer-events-auto touch-none active:scale-95 transition-colors ${
          breachCharges > 0 && breachCooldownSec <= 0
            ? 'border-orange-400/85 bg-[#1f130a]/85 text-orange-200'
            : 'border-slate-600/75 bg-[#0b101b]/75 text-slate-400'
        }`}
      >
        <span>BRCH</span>
        <span className="text-[8px] font-mono-num leading-none">
          {breachCooldownSec > 0 ? `${breachCooldownSec}s` : `${breachCharges}`}
        </span>
      </button>

      <button
        type="button"
        tabIndex={-1}
        aria-label="Toggle Crouch"
        onPointerDown={handleCrouchDown}
        className={`fixed z-20 right-[74px] bottom-[164px] sm:right-[86px] w-11 h-11 rounded-full border flex items-center justify-center text-[9px] font-display font-bold tracking-wider pointer-events-auto touch-none active:scale-95 transition-colors ${
          crouching
            ? 'border-amber-400 bg-amber-500/30 text-amber-200'
            : 'border-slate-500/75 bg-[#0b101b]/78 text-slate-200'
        }`}
      >
        DUCK
      </button>

      <button
        type="button"
        tabIndex={-1}
        aria-label="Toggle Prone"
        data-testid="touch-prone"
        onPointerDown={handleProneDown}
        className={`fixed z-20 right-[132px] bottom-[164px] sm:right-[148px] w-11 h-11 rounded-full border flex items-center justify-center text-[9px] font-display font-bold tracking-wider pointer-events-auto touch-none active:scale-95 transition-colors ${
          prone
            ? 'border-cyan-400 bg-cyan-500/30 text-cyan-200'
            : 'border-slate-500/75 bg-[#0b101b]/78 text-slate-200'
        }`}
      >
        PRN
      </button>

      <button
        type="button"
        tabIndex={-1}
        aria-label="Vent Blaster"
        onPointerDown={handleReloadDown}
        className={`fixed z-20 right-4 bottom-[182px] sm:right-6 w-11 h-11 rounded-full border flex items-center justify-center text-[9px] font-display font-bold tracking-wider pointer-events-auto touch-none active:scale-95 transition-colors ${
          reloading
            ? 'border-amber-300 bg-amber-400/30 text-amber-200'
            : 'border-slate-500/75 bg-[#0b101b]/78 text-slate-200'
        }`}
      >
        VENT
      </button>

      <button
        type="button"
        tabIndex={-1}
        aria-label="Objective Action or Rappel"
        onPointerDown={handleInteractDown}
        onPointerUp={handleInteractUp}
        onPointerCancel={handleInteractUp}
        className={`fixed z-20 right-[152px] bottom-[106px] sm:right-[166px] w-11 h-11 rounded-full border-2 flex items-center justify-center text-[9px] font-display font-bold tracking-wider pointer-events-auto touch-none transition-transform ${
          interactActive || rappelling
            ? 'scale-95 border-emerald-300 bg-emerald-400/35 text-emerald-100'
            : hasInteractPrompt
              ? 'border-emerald-400 bg-emerald-500/25 text-emerald-200'
              : 'border-slate-600/75 bg-[#0b101b]/75 text-slate-300'
        }`}
      >
        {rappelling ? 'DROP' : 'ACT'}
      </button>

      <button
        type="button"
        tabIndex={-1}
        aria-label="Jump"
        onPointerDown={handleJumpDown}
        onPointerUp={handleJumpUp}
        onPointerCancel={handleJumpUp}
        className={`fixed z-20 right-[92px] bottom-[106px] sm:right-[104px] w-[50px] h-[50px] rounded-full border-2 flex items-center justify-center text-[10px] font-display font-bold tracking-wider pointer-events-auto touch-none transition-transform ${
          jumpActive
            ? 'scale-95 border-cyan-300 bg-cyan-400/30 text-cyan-100'
            : 'border-slate-400/70 bg-[#0b101b]/78 text-slate-100'
        }`}
      >
        JUMP
      </button>

      <button
        type="button"
        tabIndex={-1}
        aria-label="Fire"
        onPointerDown={handleFireDown}
        onPointerMove={handleFireMove}
        onPointerUp={handleFireUp}
        onPointerCancel={handleFireUp}
        className={`fixed z-20 right-4 bottom-[106px] sm:right-6 w-[68px] h-[68px] rounded-full border-2 flex flex-col items-center justify-center font-display font-extrabold tracking-wider pointer-events-auto touch-none transition-transform ${
          firingActive
            ? 'scale-95 border-amber-300 bg-amber-400/40 text-amber-100'
            : 'border-amber-400/85 bg-[#1a160c]/85 text-amber-300'
        }`}
      >
        <span className="text-xs leading-none">FIRE</span>
      </button>
    </div>
  );
});
