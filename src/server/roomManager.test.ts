import test from 'node:test';
import assert from 'node:assert/strict';
import { RoomManager, type ClientTransport } from './roomManager.ts';
import type { ServerMessage } from '../shared/types.ts';

function makeClient() {
  const received: ServerMessage[] = [];
  let closed = false;
  const transport: ClientTransport = {
    send: (msg) => received.push(msg),
    close: () => {
      closed = true;
    },
  };
  return { transport, received, isClosed: () => closed };
}

test('RoomManager creates private rooms with codes, enforces lock/not-found, and runs host controls', () => {
  const mgr = new RoomManager({ reconnectGraceMs: 5000 });
  const host = makeClient();
  const guest = makeClient();

  // Create private room
  const hostSession = mgr.handleJoin(host.transport, {
    type: 'join',
    name: 'HostLead',
    mode: 'tactical',
    mapId: 'annex',
    createPrivate: true,
    useSiegeLobby: true,
  });
  assert.ok(hostSession);
  const hostWelcome = host.received.find((m) => m.type === 'welcome');
  assert.ok(hostWelcome && hostWelcome.type === 'welcome');
  assert.ok(hostWelcome.roomCode && hostWelcome.roomCode.length === 6);
  assert.equal(hostWelcome.isHost, true);
  assert.ok(hostWelcome.reconnectToken && hostWelcome.reconnectToken.length >= 12);

  // Invalid room code -> ROOM_NOT_FOUND
  const bad = makeClient();
  const badSession = mgr.handleJoin(bad.transport, {
    type: 'join',
    name: 'Lost',
    roomCode: 'ZZZZZZ',
  });
  assert.equal(badSession, null);
  assert.ok(bad.received.some((m) => m.type === 'room_error' && m.code === 'ROOM_NOT_FOUND'));

  // Valid room code -> guest joins same private room as non-host
  const guestSession = mgr.handleJoin(guest.transport, {
    type: 'join',
    name: 'GuestTwo',
    roomCode: hostWelcome.roomCode,
  });
  assert.ok(guestSession);
  const guestWelcome = guest.received.find((m) => m.type === 'welcome');
  assert.ok(guestWelcome && guestWelcome.type === 'welcome');
  assert.equal(guestWelcome.roomCode, hostWelcome.roomCode);
  assert.equal(guestWelcome.isHost, false);

  // Non-host attempting host control -> NOT_HOST error
  mgr.handleMessage(guestSession, { type: 'room_control', action: 'lock_room', locked: true });
  assert.ok(guest.received.some((m) => m.type === 'room_error' && m.code === 'NOT_HOST'));

  // Host locks room -> third player rejected with ROOM_LOCKED
  mgr.handleMessage(hostSession, { type: 'room_control', action: 'lock_room', locked: true });
  const intruder = makeClient();
  const intruderSession = mgr.handleJoin(intruder.transport, {
    type: 'join',
    name: 'LateJoin',
    roomCode: hostWelcome.roomCode,
  });
  assert.equal(intruderSession, null);
  assert.ok(intruder.received.some((m) => m.type === 'room_error' && m.code === 'ROOM_LOCKED'));

  // Host kicks guest
  mgr.handleMessage(hostSession, {
    type: 'room_control',
    action: 'kick',
    targetPlayerId: guestSession.playerId,
  });
  assert.ok(guest.received.some((m) => m.type === 'room_error' && m.code === 'KICKED'));
  assert.equal(guest.isClosed(), true);
});

test('RoomManager reconnects player to the exact same slot and transfers host on permanent leave', () => {
  const mgr = new RoomManager({ reconnectGraceMs: 5000 });
  const p1 = makeClient();
  const p2 = makeClient();
  const now = Date.now();

  const s1 = mgr.handleJoin(
    p1.transport,
    { type: 'join', name: 'Alpha', mode: 'tactical', createPrivate: true },
    now
  )!;
  const w1 = p1.received.find((m) => m.type === 'welcome')!;
  assert.equal(w1.type, 'welcome');
  const roomCode = w1.roomCode!;
  const token1 = w1.reconnectToken!;

  const s2 = mgr.handleJoin(
    p2.transport,
    { type: 'join', name: 'Bravo', roomCode },
    now + 20
  )!;
  assert.ok(s2);

  // Disconnect Alpha -> slot preserved during grace period
  mgr.handleDisconnect(s1, now + 100);
  const p1Reconnected = makeClient();
  const s1Back = mgr.handleJoin(
    p1Reconnected.transport,
    { type: 'join', name: 'Alpha', roomCode, reconnectToken: token1 },
    now + 1000
  )!;
  assert.ok(s1Back);
  assert.equal(s1Back.playerId, s1.playerId, 'Reconnect must reclaim the exact same playerId slot');
  const w1Back = p1Reconnected.received.find((m) => m.type === 'welcome')!;
  assert.equal(w1Back.type, 'welcome');
  assert.equal(w1Back.isHost, true, 'Reconnected host retains host privileges');

  // Disconnect Alpha again and let grace window expire -> Bravo becomes host
  mgr.handleDisconnect(s1Back, now + 2000);
  mgr.step(now + 8000);
  mgr.handleMessage(s2, { type: 'room_control', action: 'lock_room', locked: true }, now + 8050);
  assert.equal(
    p2.received.some((m) => m.type === 'room_error' && m.code === 'NOT_HOST'),
    false,
    'Bravo should be promoted to host after Alpha grace period expires'
  );
});
