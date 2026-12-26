import test from 'node:test';
import assert from 'node:assert/strict';
import { computeJoystickVector, resolveWebSocketUrl } from './mobile.ts';

test('computeJoystickVector applies deadzone, clamps radius, and detects sprint push', () => {
  const insideDeadzone = computeJoystickVector(3, -3, 50, 0.14);
  assert.equal(insideDeadzone.moveForward, 0);
  assert.equal(insideDeadzone.moveRight, 0);
  assert.equal(insideDeadzone.sprinting, false);

  const fullForward = computeJoystickVector(0, -80, 50, 0.14);
  assert.ok(fullForward.moveForward > 0.99);
  assert.equal(fullForward.knobY, -50);
  assert.equal(fullForward.sprinting, true);

  const strafeRight = computeJoystickVector(45, 0, 50, 0.14);
  assert.ok(strafeRight.moveRight > 0.8);
  assert.equal(strafeRight.sprinting, false);
});

test('resolveWebSocketUrl handles VITE_WS_URL, HTTP hosts, and capacitor:// offline origins', () => {
  assert.equal(
    resolveWebSocketUrl('wss://arena.example.com/ws', { protocol: 'capacitor:', host: 'localhost' }),
    'wss://arena.example.com/ws'
  );
  assert.equal(
    resolveWebSocketUrl(undefined, { protocol: 'https:', host: 'play.example.com' }),
    'wss://play.example.com/ws'
  );
  assert.equal(
    resolveWebSocketUrl(undefined, { protocol: 'capacitor:', host: 'localhost' }),
    null
  );
  assert.equal(
    resolveWebSocketUrl(undefined, { protocol: 'https:', host: 'player.github.io' }),
    null
  );
  assert.equal(
    resolveWebSocketUrl('wss://arena.example.com/ws', { protocol: 'https:', host: 'player.github.io' }),
    'wss://arena.example.com/ws'
  );
});
