// REWIND. -- client
(function () {
  const socket = io();

  const AVATARS = ['📼', '🎮', '📟', '💿', '🕹️', '📺', '🎧', '🧃', '☎️', '💾'];

  const state = {
    me: { name: '', avatar: AVATARS[0] },
    rooms: [],
    room: null, // last snapshot from server
    isHost: false,
    youId: null,
    ytPlayer: null,
    ytApiReady: false,
    ytQueueFns: [],
    loadedItemId: null,
    pendingState: undefined,
  };

  try {
    const saved = JSON.parse(localStorage.getItem('rewind.me') || 'null');
    if (saved && saved.name) state.me = saved;
  } catch (e) {}

  // ---------------------------------------------------------------- DOM refs
  const $ = (sel) => document.querySelector(sel);
  const screenLanding = $('#screen-landing');
  const screenRoom = $('#screen-room');
  const nicknameInput = $('#nickname');
  const avatarRow = $('#avatar-row');
  const roomListEl = $('#room-list');
  const newRoomModal = $('#new-room-modal');

  nicknameInput.value = state.me.name;

  AVATARS.forEach((a) => {
    const btn = document.createElement('button');
    btn.className = 'avatar-btn' + (a === state.me.avatar ? ' selected' : '');
    btn.textContent = a;
    btn.type = 'button';
    btn.addEventListener('click', () => {
      state.me.avatar = a;
      avatarRow.querySelectorAll('.avatar-btn').forEach((b) => b.classList.remove('selected'));
      btn.classList.add('selected');
      persistMe();
    });
    avatarRow.appendChild(btn);
  });

  function persistMe() {
    state.me.name = nicknameInput.value.trim();
    try { localStorage.setItem('rewind.me', JSON.stringify(state.me)); } catch (e) {}
  }
  nicknameInput.addEventListener('input', persistMe);

  // ---------------------------------------------------------------- rooms list
  socket.on('room:list', (rooms) => {
    state.rooms = rooms;
    renderRoomList();
  });

  function renderRoomList() {
    if (!state.rooms.length) {
      roomListEl.innerHTML = '<p class="empty-hint">no rooms yet. start one!</p>';
      return;
    }
    roomListEl.innerHTML = '';
    state.rooms.forEach((r) => {
      const card = document.createElement('div');
      card.className = 'room-card';
      const moodEmoji = r.mood === 'music' ? '🎵' : r.mood === 'watch' ? '🎬' : '📼';
      card.innerHTML = `
        <div>
          <div class="room-card-name">${moodEmoji} ${escapeHtml(r.name)}</div>
          <div class="room-card-meta">👀 ${r.userCount} here ${r.nowPlayingTitle ? '· ▶ ' + escapeHtml(r.nowPlayingTitle) : ''}</div>
        </div>
        <button class="btn-solid small">join</button>
      `;
      card.addEventListener('click', () => joinRoom(r.id));
      roomListEl.appendChild(card);
    });
  }

  // ---------------------------------------------------------------- new room modal
  $('#btn-new-room').addEventListener('click', () => newRoomModal.classList.remove('hidden'));
  $('#btn-cancel-room').addEventListener('click', () => newRoomModal.classList.add('hidden'));
  let selectedMood = 'mixed';
  document.querySelectorAll('.mood-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.mood-btn').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      selectedMood = btn.dataset.mood;
    });
  });
  $('#btn-create-room').addEventListener('click', () => {
    const name = $('#new-room-name').value.trim();
    if (!name) { $('#new-room-name').focus(); return; }
    socket.emit('room:create', { name, mood: selectedMood }, (res) => {
      if (res && res.ok) {
        newRoomModal.classList.add('hidden');
        joinRoom(res.roomId);
      }
    });
  });

  // ---------------------------------------------------------------- join / leave
  function joinRoom(roomId) {
    if (!nicknameInput.value.trim()) {
      nicknameInput.focus();
      nicknameInput.placeholder = 'pick a nickname first!';
      return;
    }
    persistMe();
    socket.emit('room:join', { roomId, name: state.me.name, avatar: state.me.avatar }, (res) => {
      if (!res || !res.ok) { alert((res && res.error) || 'Could not join room'); return; }
      state.youId = res.you.id;
      state.isHost = res.isHost;
      applyRoomSnapshot(res.room);
      showRoom();
    });
  }

  $('#btn-leave').addEventListener('click', () => {
    socket.emit('room:leave');
    state.room = null;
    state.loadedItemId = null;
    showLanding();
  });

  function showRoom() { screenLanding.classList.add('hidden'); screenRoom.classList.remove('hidden'); }
  function showLanding() { screenRoom.classList.add('hidden'); screenLanding.classList.remove('hidden'); }

  // ---------------------------------------------------------------- room state
  socket.on('room:state', (room) => {
    if (!state.room || room.id !== state.room.id) return;
    applyRoomSnapshot(room);
  });
  socket.on('room:user_joined', () => {}); // room:state already carries full user list

  function applyRoomSnapshot(room) {
    const prevHost = state.room ? state.room.hostId : null;
    state.room = room;
    state.isHost = room.hostId === state.youId;
    $('#room-title').textContent = room.name;
    $('#room-mood-emoji').textContent = room.mood === 'music' ? '🎵' : room.mood === 'watch' ? '🎬' : '📼';
    $('#room-users-count').textContent = `👀 ${room.users.length} here`;
    renderUserList();
    renderQueue();
    renderChatFull();
    applyPlayerState(room.nowPlaying);
  }

  function renderUserList() {
    const ul = $('#user-list');
    ul.innerHTML = '';
    state.room.users.forEach((u) => {
      const chip = document.createElement('span');
      chip.className = 'user-chip';
      chip.style.borderColor = u.color;
      chip.textContent = `${u.avatar} ${u.name}` + (u.id === state.room.hostId ? ' 👑' : '');
      ul.appendChild(chip);
    });
  }

  // ---------------------------------------------------------------- chat
  const chatMessages = $('#chat-messages');
  function renderChatFull() {
    chatMessages.innerHTML = '';
    state.room.chat.forEach(appendChatMsg);
  }
  function appendChatMsg(msg) {
    const row = document.createElement('div');
    row.className = 'chat-msg' + (msg.system ? ' system' : '');
    if (msg.system) {
      row.innerHTML = `<div class="bubble">${escapeHtml(msg.text)}</div>`;
    } else {
      row.innerHTML = `<div class="bubble"><span class="name" style="color:${msg.color}">${msg.avatar} ${escapeHtml(msg.name)}:</span>${escapeHtml(msg.text)}</div>`;
    }
    chatMessages.appendChild(row);
    chatMessages.scrollTop = chatMessages.scrollHeight;
  }
  socket.on('chat:new', (msg) => {
    if (!state.room) return;
    state.room.chat.push(msg);
    appendChatMsg(msg);
  });

  $('#chat-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const input = $('#chat-input');
    const text = input.value.trim();
    if (!text) return;
    socket.emit('chat:send', { text });
    input.value = '';
  });

  // ---------------------------------------------------------------- reactions
  document.querySelectorAll('.react-btn').forEach((btn) => {
    btn.addEventListener('click', () => socket.emit('reaction:send', { emoji: btn.dataset.emoji }));
  });
  socket.on('reaction:new', ({ emoji }) => spawnFloatingEmoji(emoji));
  function spawnFloatingEmoji(emoji) {
    const layer = $('#reaction-layer');
    const el = document.createElement('div');
    el.className = 'floating-emoji';
    el.textContent = emoji;
    el.style.left = (10 + Math.random() * 80) + '%';
    layer.appendChild(el);
    setTimeout(() => el.remove(), 2500);
  }

  // ---------------------------------------------------------------- queue
  function renderQueue() {
    const list = $('#queue-list');
    list.innerHTML = '';
    if (!state.room.queue.length) {
      list.innerHTML = '<p class="empty-hint">queue is empty. add something below!</p>';
      return;
    }
    state.room.queue.forEach((item) => {
      const li = document.createElement('li');
      li.className = 'queue-item' + (state.room.nowPlaying && state.room.nowPlaying.itemId === item.id ? ' playing' : '');
      li.innerHTML = `
        <div class="queue-item-info">
          <span class="queue-item-title">${item.type === 'clip' ? '🎬' : '🎵'} ${escapeHtml(item.title)}</span>
          <span class="queue-item-meta">added by ${escapeHtml(item.addedBy)}</span>
        </div>
        <button class="queue-item-remove" title="remove">✕</button>
      `;
      li.querySelector('.queue-item-remove').addEventListener('click', () => {
        socket.emit('queue:remove', { itemId: item.id });
      });
      list.appendChild(li);
    });
  }
  socket.on('queue:update', (queue) => {
    if (!state.room) return;
    state.room.queue = queue;
    renderQueue();
  });
  socket.on('queue:error', ({ message }) => alert(message));

  $('#queue-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const url = $('#queue-url').value.trim();
    const title = $('#queue-title').value.trim();
    const type = $('#queue-type').value;
    if (!url) return;
    socket.emit('queue:add', { url, title, type });
    $('#queue-url').value = '';
    $('#queue-title').value = '';
  });

  // ---------------------------------------------------------------- skip votes
  $('#btn-skip').addEventListener('click', () => socket.emit('player:skip_vote'));
  socket.on('player:skip_votes', ({ count, needed }) => {
    $('#skip-votes').textContent = count ? `(${count}/${needed})` : '';
  });

  // ---------------------------------------------------------------- YouTube player
  window.onYouTubeIframeAPIReady = function () {
    state.ytApiReady = true;
    state.ytQueueFns.forEach((fn) => fn());
    state.ytQueueFns = [];
  };

  function ensureYtPlayer(cb) {
    if (state.ytPlayer) { cb && cb(); return; }
    const create = () => {
      state.ytPlayer = new YT.Player('yt-player', {
        width: '100%',
        height: '100%',
        playerVars: { rel: 0, modestbranding: 1, playsinline: 1 },
        events: {
          onReady: () => { cb && cb(); },
          onStateChange: onPlayerStateChange,
        },
      });
    };
    if (window.YT && window.YT.Player) create();
    else state.ytQueueFns.push(create);
  }

  function onPlayerStateChange(e) {
    if (!state.room) return;
    if (e.data === YT.PlayerState.ENDED && state.isHost) {
      socket.emit('player:ended');
      return;
    }
    if (!state.isHost) return; // only the host's controls drive the shared state
    if (e.data === YT.PlayerState.PLAYING) {
      socket.emit('player:control', { action: 'play', positionSec: state.ytPlayer.getCurrentTime() });
    } else if (e.data === YT.PlayerState.PAUSED) {
      socket.emit('player:control', { action: 'pause', positionSec: state.ytPlayer.getCurrentTime() });
    }
  }

  $('#btn-playpause').addEventListener('click', () => {
    if (!state.ytPlayer || !state.room || !state.room.nowPlaying) return;
    if (!state.isHost) return;
    const playerState = state.ytPlayer.getPlayerState();
    if (playerState === YT.PlayerState.PLAYING) state.ytPlayer.pauseVideo();
    else state.ytPlayer.playVideo();
  });

  socket.on('player:state', (nowPlaying) => applyPlayerState(nowPlaying));

  function applyPlayerState(nowPlaying) {
    if (!state.room) return;
    state.room.nowPlaying = nowPlaying;
    renderQueue();
    if (!nowPlaying) {
      $('#np-title').textContent = '—';
      $('#player-empty').classList.remove('hidden');
      return;
    }
    const item = state.room.queue.find((q) => q.id === nowPlaying.itemId);
    if (!item) return;
    $('#np-title').textContent = (item.type === 'clip' ? '🎬 ' : '🎵 ') + item.title;
    $('#player-empty').classList.add('hidden');

    const elapsed = nowPlaying.isPlaying ? (Date.now() - nowPlaying.updatedAt) / 1000 : 0;
    const targetPos = Math.max(0, nowPlaying.positionSec + elapsed);

    ensureYtPlayer(() => {
      if (state.loadedItemId !== item.id) {
        state.loadedItemId = item.id;
        if (nowPlaying.isPlaying) {
          state.ytPlayer.loadVideoById({ videoId: item.youtubeId, startSeconds: targetPos });
        } else {
          state.ytPlayer.cueVideoById({ videoId: item.youtubeId, startSeconds: targetPos });
        }
      } else if (!state.isHost) {
        // keep non-host clients loosely synced with the host
        try {
          const cur = state.ytPlayer.getCurrentTime();
          if (Math.abs(cur - targetPos) > 2) state.ytPlayer.seekTo(targetPos, true);
        } catch (e) {}
        if (nowPlaying.isPlaying) state.ytPlayer.playVideo();
        else state.ytPlayer.pauseVideo();
      }
    });
  }

  // ---------------------------------------------------------------- utils
  function escapeHtml(str) {
    return (str || '').replace(/[&<>"']/g, (c) => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
    }[c]));
  }
})();
