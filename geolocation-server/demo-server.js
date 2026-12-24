'use strict';

const http = require('node:http');
const { Server } = require('socket.io');
const { DemoRegistry, DemoError } = require('./demo-core');

function createDemoServer({ registry = new DemoRegistry(), allowedOrigins = [
  'http://127.0.0.1:5173', 'http://localhost:5173', 'http://127.0.0.1:3001', 'http://localhost:3001',
], requestHandler, requestAllowed = () => true } = {}) {
  const server = http.createServer((request, response) => {
    if (!requestAllowed(request)) {
      response.writeHead(403, { 'Content-Type': 'application/json' });
      response.end(JSON.stringify({ error: 'Local request required' }));
      return;
    }
    if (request.method === 'GET' && request.url === '/health') {
      response.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
      response.end(JSON.stringify(registry.health()));
    } else if (requestHandler) {
      requestHandler(request, response);
    } else {
      response.writeHead(404, { 'Content-Type': 'application/json' });
      response.end(JSON.stringify({ error: 'Not found' }));
    }
  });

  const originAllowed = origin => !origin || (typeof allowedOrigins === 'function' ? allowedOrigins(origin) : allowedOrigins.includes(origin));
  const io = new Server(server, {
    cors: { origin: (origin, callback) => callback(null, originAllowed(origin)) },
    allowRequest: (request, callback) => callback(null, originAllowed(request.headers.origin) && requestAllowed(request)),
    maxHttpBufferSize: 4096,
  });

  io.on('connection', socket => {
    function handle(eventName, fn) {
      socket.on(eventName, (payload, ack) => {
        // No callback means no operation: clients must acknowledge every request.
        if (typeof ack !== 'function') return;
        try {
          ack(fn(payload));
        } catch (error) {
          if (error instanceof DemoError) {
            ack({ ok: false, code: error.code, error: error.message });
          } else {
            console.error('Unexpected synthetic demo error:', error.name);
            ack({ ok: false, code: 'internal_error', error: 'Demo service error' });
          }
        }
      });
    }
    handle('register', payload => registry.register(socket.id, payload));
    handle('update_location', payload => registry.updateLocation(socket.id, payload));
    handle('drowsy_alert', payload => {
      const { ack, deliveries } = registry.alert(socket.id, payload);
      for (const { socketId, event } of deliveries) {
        io.to(socketId).emit('nearby_alert', event);
      }
      return ack;
    });
    handle('unregister', () => registry.remove(socket.id));
    socket.on('disconnect', () => registry.remove(socket.id));
  });

  const timer = setInterval(() => registry.prune(), 1000);
  timer.unref();

  return {
    registry, io, server,
    start(port = 3001) {
      return new Promise((resolve, reject) => {
        server.once('error', reject);
        server.listen(port, '127.0.0.1', () => {
          server.removeListener('error', reject);
          resolve(server.address().port);
        });
      });
    },
    close() {
      clearInterval(timer);
      return new Promise(resolve => io.close(resolve));
    },
  };
}

if (require.main === module) {
  const demo = createDemoServer();
  const port = Number(process.env.DRIVESENSE_DEMO_PORT || 3001);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    console.error('Invalid DRIVESENSE_DEMO_PORT');
    process.exit(1);
  }
  demo.start(port).then(actual => {
    console.log('DriveSense synthetic geolocation demo running on http://127.0.0.1:' + actual);
    console.log('Local simulation only. No Redis or real GPS data.');
  }).catch(error => {
    console.error('Unable to start demo server:', error.message);
    process.exitCode = 1;
  });
  for (const signal of ['SIGINT', 'SIGTERM']) {
    process.once(signal, () => demo.close().then(() => { process.exitCode = 0; }));
  }
}
module.exports = { createDemoServer };
