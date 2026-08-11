const { io } = require('socket.io-client');

function connect(name) {
  return io('http://localhost:3000', { transports: ['websocket'] });
}

async function main() {
  const a = connect('A');
  const b = connect('B');

  let roomId;
  a.on('room:list', (rooms) => { if (rooms.length) roomId = rooms[0].id; });

  await new Promise((res) => a.on('connect', res));
  await new Promise((res) => b.on('connect', res));
  await new Promise((res) => setTimeout(res, 300));
  console.log('rooms seen by A:', roomId ? 'ok' : 'MISSING');

  const joinA = await new Promise((res) => a.emit('room:join', { roomId, name: 'Ashu', avatar: '📼' }, res));
  console.log('A joined:', joinA.ok, 'isHost:', joinA.isHost, 'queueLen:', joinA.room.queue.length);

  const joinB = await new Promise((res) => b.emit('room:join', { roomId, name: 'Beena', avatar: '🎮' }, res));
  console.log('B joined:', joinB.ok, 'isHost:', joinB.isHost);

  const bGotChat = new Promise((res) => b.once('chat:new', (m) => res(m)));
  a.emit('chat:send', { text: 'yo saturday morning gang' });
  const chatMsg = await bGotChat;
  console.log('B received chat from A:', chatMsg.text === 'yo saturday morning gang' ? 'PASS' : 'FAIL', chatMsg);

  const bGotQueue = new Promise((res) => b.once('queue:update', (q) => res(q)));
  a.emit('queue:add', { url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ', title: 'Test Song', type: 'song' });
  const queue = await bGotQueue;
  console.log('B saw queue update, len:', queue.length, queue.length >= 1 ? 'PASS' : 'FAIL');

  const bGotState = new Promise((res) => b.once('player:state', (s) => res(s)));
  const state = await bGotState;
  console.log('B saw player:state:', state ? 'PASS (itemId=' + state.itemId + ')' : 'FAIL (null)');

  a.emit('room:leave');
  await new Promise((res) => setTimeout(res, 200));

  a.close(); b.close();
  process.exit(0);
}

main().catch((e) => { console.error(e); process.exit(1); });
