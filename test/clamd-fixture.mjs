import net from 'node:net';
import { once } from 'node:events';

export async function startTestScanner(reply = () => 'stream: OK\0') {
  const command = Buffer.from('zINSTREAM\0');
  const server = net.createServer((socket) => {
    let incoming = Buffer.alloc(0);
    socket.on('error', () => socket.destroy());
    socket.on('data', (chunk) => {
      incoming = Buffer.concat([incoming, chunk]);
      if (incoming.length < command.length + 4) return;
      if (!incoming.subarray(0, command.length).equals(command)) return socket.destroy();
      const size = incoming.readUInt32BE(command.length);
      const end = command.length + 4 + size;
      if (incoming.length < end + 4) return;
      if (incoming.readUInt32BE(end) !== 0) return socket.destroy();
      const result = reply(incoming.subarray(command.length + 4, end));
      if (result) socket.end(result);
      else socket.destroy();
    });
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  return server;
}
