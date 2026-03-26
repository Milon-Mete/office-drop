const express = require('express');
const http = require('http');
const { Server } = require('socket.io');

const app = express();
const server = http.createServer(app);
const io = new Server(server);

app.use(express.static((__dirname, './client')));

// Keep track of device names
const devices = {};

io.on('connection', (socket) => {
    // When a new device joins, it registers its name
    socket.on('register', (name) => {
        devices[socket.id] = name;
        console.log(`${name} connected.`);
        // Broadcast the new device's name and ID to everyone else
        socket.broadcast.emit('peer-joined', { id: socket.id, name: name });
    });

    socket.on('signal', (data) => {
        io.to(data.to).emit('signal', {
            from: socket.id,
            name: devices[socket.id],
            signal: data.signal
        });
    });

    socket.on('disconnect', () => {
        const name = devices[socket.id] || "A device";
        console.log(`${name} disconnected.`);
        socket.broadcast.emit('peer-left', { id: socket.id, name: name });
        delete devices[socket.id];
    });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, '0.0.0.0', () => {
    console.log(`Server running on http://localhost:${PORT}`);
});
