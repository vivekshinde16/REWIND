// REWIND. -- server.js
// Express + Socket.IO backend for real-time chat rooms with a synced
// YouTube-based "now playing" queue (music videos AND short/funny clips).
//
// In-memory only -- state resets if the server restarts. That's fine for a
// prototype; swap the ROOMS Map for a real DB (Redis/Postgres) to persist.

const path = require('path');
const http = require('http');
const express = require('express');
const { Server } = require('socket.io');
const { customAlphabet } = require('nanoid');

const nanoid = customAlphabet('23456789ABCDEFGHJKLMNPQRSTUVWXYZ', 6);
const userId = customAlphabet('abcdefghijklmnopqrstuvwxyz0123456789', 10);

const app = express();
const server = http.createServer(app);
const io = new Server(server, { cors: { origin: '*' } });

app.use(express.static(path.join(__dirname, 'public')));
app.get('/healthz', (req, res) => res.json({ ok: true, rooms: rooms.size }));

// ---------------------------------------------------------------------------
// Data model
// ---------------------------------------------------------------------------
// room = {
//   id, name, mood ('music' | 'watch' | 'mixed'), createdAt,
//   hostId (a userId, not socket id),
//   users: Map(userId -> { id, socketId, name, avatar, color, joinedAt }),
//   queue: [{ id, type: 'song'|'clip', youtubeId, title, addedBy }],
//   nowPlaying: null | { itemId, isPlaying, positionSec, updatedAt },
//   skipVotes: Set(userId),
//   chat: [{ id, userId, name, avatar, color, text, ts, system }]
// }

const rooms = new Map();
const AVATARS = ['📼', '🎮', '📟', '💿', '🕹️', '📺', '🎧', '🧃', '☎️', '💾'];
const COLORS = ['#ff5fae', '#5fd3ff', '#ffe15f', '#8cff5f', '#c88cff', '#ff9d5f'];

function makeRoom(name, mood) {
  const id = nanoid();
  const room = {
    id,
    name,
    mood: mood || 'mixed',
    createdAt: Date.now(),
    hostId: null,
    users: new Map(),
    queue: [],
    nowPlaying: null,
    skipVotes: new Set(),
    chat: [],
  };
  rooms.set(id, room);
  return room;
}

function seedDemoRooms() {
  const recRoom = makeRoom('The Rec Room', 'music');
  recRoom.queue.push({
    id: nanoid(),
    type: 'song',
    youtubeId: 'dQw4w9WgXcQ',
    title: 'Rick Astley - Never Gonna Give You Up',
    addedBy: 'REWIND.',
  });
  const satMorning = makeRoom('Saturday Morning', 'watch');
  satMorning.queue.push({
    id: nanoid(),
    type: 'clip',
    youtubeId: 'dQw4w9WgXcQ',
    title: 'The Ultimate Classic (you know why)',
    addedBy: 'REWIND.',
  });
}
seedDemoRooms();

function publicRoomList() {
  return Array.from(rooms.values()).map((r) => ({
    id: r.id,
    name: r.name,
    mood: r.mood,
    userCount: r.users.size,
    nowPlayingTitle: r.nowPlaying
      ? (r.queue.find((q) => q.id === r.nowPlaying.itemId) || {}).title
      : null,
  }));
}

function publicUser(u) {
  return { id: u.id, name: u.name, avatar: u.avatar, color: u.color };
}

function roomSnapshot(room) {
  return {
    id: room.id,
    name: room.name,
    mood: room.mood,
    hostId: room.hostId,
    users: Array.from(room.users.values()).map(publicUser),
    queue: room.queue,
    nowPlaying: room.nowPlaying,
    skipVoteCount: room.skipVotes.size,
    chat: room.chat.slice(-100),
  };
}

function broadcastRoomList() {
  io.emit('room:list', publicRoomList());
}

function broadcastRoom(room, event, payload) {
  io.to(room.id).emit(event, payload);
}

function systemMessage(room, text) {
  const msg = {
    id: nanoid(),
    userId: 'system',
    name: 'REWIND.',
    avatar: '📼',
    color: '#ffe15f',
    text,
    ts: Date.now(),
    system: true,
  };
  room.chat.push(msg);
  if (room.chat.length > 300) room.chat.shift();
  broadcastRoom(room, 'chat:new', msg);
}

// Parses a YouTube video ID out of a full URL, share link, shorts link, or a
// bare 11-char ID pasted directly.
function extractYouTubeId(input) {
  if (!input) return null;
  const trimmed = input.trim();
  if (/^[\w-]{11}$/.test(trimmed)) return trimmed;
  const patterns = [
    /(?:youtube\.com\/watch\?v=)([\w-]{11})/,
    /(?:youtu\.be\/)([\w-]{11})/,
    /(?:youtube\.com\/shorts\/)([\w-]{11})/,
    /(?:youtube\.com\/embed\/)([\w-]{11})/,
  ];
  for (const re of patterns) {
    const m = trimmed.match(re);
    if (m) return m[1];
  }
  return null;
}

function ensureHost(room) {
  if (room.hostId && room.users.has(room.hostId)) return;
  const next = room.users.keys().next();
  room.hostId = next.done ? null : next.value;
}

function startItem(room, itemId, positionSec = 0) {
  room.nowPlaying = {
    itemId,
    isPlaying: true,
    positionSec,
    updatedAt: Date.now(),
  };
  room.skipVotes.clear();
}

function advanceQueue(room) {
  if (!room.nowPlaying) {
    if (room.queue.length) startItem(room, room.queue[0].id);
    return;
  }
  const idx = room.queue.findIndex((q) => q.id === room.nowPlaying.itemId);
  const nextItem = room.queue[idx + 1];
  if (nextItem) {
    startItem(room, nextItem.id);
  } else {
    room.nowPlaying = null;
    room.skipVotes.clear();
  }
}

io.on('connection', (socket) => {
  socket.emit('room:list', publicRoomList());

  let currentRoomId = null;
  let uid = null;

  socket.on('room:create', ({ name, mood }, cb) => {
    const clean = (name || '').trim().slice(0, 40) || 'Untitled Room';
    const room = makeRoom(clean, mood === 'music' || mood === 'watch' ? mood : 'mixed');
    broadcastRoomList();
    cb && cb({ ok: true, roomId: room.id });
  });

  socket.on('room:join', ({ roomId, name, avatar }, cb) => {
    const room = rooms.get(roomId);
    if (!room) return cb && cb({ ok: false, error: 'Room not found' });

    uid = userId();
    currentRoomId = roomId;
    socket.join(roomId);

    const user = {
      id: uid,
      socketId: socket.id,
      name: (name || 'Anon').trim().slice(0, 24) || 'Anon',
      avatar: AVATARS.includes(avatar) ? avatar : AVATARS[Math.floor(Math.random() * AVATARS.length)],
      color: COLORS[Math.floor(Math.random() * COLORS.length)],
      joinedAt: Date.now(),
    };
    room.users.set(uid, user);
    ensureHost(room);

    cb && cb({ ok: true, you: publicUser(user), isHost: room.hostId === uid, room: roomSnapshot(room) });
    socket.to(roomId).emit('room:user_joined', publicUser(user));
    socket.to(roomId).emit('room:state', roomSnapshot(room));
    systemMessage(room, `${user.avatar} ${user.name} wandered into the room.`);
    broadcastRoomList();
  });

  function leaveCurrentRoom(reason) {
    if (!currentRoomId || !uid) return;
    const room = rooms.get(currentRoomId);
    if (!room) return;
    const user = room.users.get(uid);
    room.users.delete(uid);
    room.skipVotes.delete(uid);
    ensureHost(room);
    if (user) systemMessage(room, `${user.avatar} ${user.name} ${reason || 'left the room.'}`);
    broadcastRoom(room, 'room:state', roomSnapshot(room));
    broadcastRoomList();
    socket.leave(currentRoomId);
    currentRoomId = null;
    uid = null;
  }

  socket.on('room:leave', () => leaveCurrentRoom('left the room.'));
  socket.on('disconnect', () => leaveCurrentRoom('disconnected.'));

  socket.on('chat:send', ({ text }) => {
    const room = rooms.get(currentRoomId);
    const user = room && room.users.get(uid);
    if (!room || !user) return;
    const clean = (text || '').toString().slice(0, 500).trim();
    if (!clean) return;
    const msg = {
      id: nanoid(),
      userId: uid,
      name: user.name,
      avatar: user.avatar,
      color: user.color,
      text: clean,
      ts: Date.now(),
    };
    room.chat.push(msg);
    if (room.chat.length > 300) room.chat.shift();
    broadcastRoom(room, 'chat:new', msg);
  });

  socket.on('reaction:send', ({ emoji }) => {
    const room = rooms.get(currentRoomId);
    const user = room && room.users.get(uid);
    if (!room || !user) return;
    const safe = (emoji || '').toString().slice(0, 8);
    if (!safe) return;
    broadcastRoom(room, 'reaction:new', { emoji: safe, name: user.name, color: user.color });
  });

  socket.on('queue:add', ({ url, title, type }) => {
    const room = rooms.get(currentRoomId);
    const user = room && room.users.get(uid);
    if (!room || !user) return;
    const youtubeId = extractYouTubeId(url);
    if (!youtubeId) {
      socket.emit('queue:error', { message: "Couldn't find a YouTube video in that link/ID." });
      return;
    }
    const item = {
      id: nanoid(),
      type: type === 'clip' ? 'clip' : 'song',
      youtubeId,
      title: (title || 'Untitled').toString().slice(0, 120),
      addedBy: user.name,
    };
    room.queue.push(item);
    broadcastRoom(room, 'queue:update', room.queue);
    systemMessage(room, `${user.avatar} ${user.name} queued "${item.title}"`);
    if (!room.nowPlaying) advanceQueue(room);
    broadcastRoom(room, 'player:state', room.nowPlaying);
    broadcastRoomList();
  });

  socket.on('queue:remove', ({ itemId }) => {
    const room = rooms.get(currentRoomId);
    const user = room && room.users.get(uid);
    if (!room || !user) return;
    const wasPlaying = room.nowPlaying && room.nowPlaying.itemId === itemId;
    room.queue = room.queue.filter((q) => q.id !== itemId);
    if (wasPlaying) advanceQueue(room);
    broadcastRoom(room, 'queue:update', room.queue);
    broadcastRoom(room, 'player:state', room.nowPlaying);
  });

  // Host-only playback control (play/pause/seek).
  socket.on('player:control', ({ action, positionSec }) => {
    const room = rooms.get(currentRoomId);
    if (!room || room.hostId !== uid || !room.nowPlaying) return;
    if (action === 'play') room.nowPlaying.isPlaying = true;
    if (action === 'pause') room.nowPlaying.isPlaying = false;
    if (typeof positionSec === 'number') room.nowPlaying.positionSec = positionSec;
    room.nowPlaying.updatedAt = Date.now();
    socket.to(currentRoomId).emit('player:state', room.nowPlaying);
  });

  // Fired by the host's client when the current video ends naturally.
  socket.on('player:ended', () => {
    const room = rooms.get(currentRoomId);
    if (!room || room.hostId !== uid) return;
    advanceQueue(room);
    broadcastRoom(room, 'player:state', room.nowPlaying);
    broadcastRoomList();
  });

  socket.on('player:skip_vote', () => {
    const room = rooms.get(currentRoomId);
    const user = room && room.users.get(uid);
    if (!room || !user || !room.nowPlaying) return;
    room.skipVotes.add(uid);
    const needed = Math.max(1, Math.ceil(room.users.size / 2));
    broadcastRoom(room, 'player:skip_votes', { count: room.skipVotes.size, needed });
    if (room.skipVotes.size >= needed || room.hostId === uid) {
      systemMessage(room, `⏭ Skipped by vote.`);
      advanceQueue(room);
      broadcastRoom(room, 'player:state', room.nowPlaying);
      broadcastRoom(room, 'queue:update', room.queue);
      broadcastRoomList();
    }
  });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => {
  console.log(`REWIND. is live on port ${PORT}`);
});
