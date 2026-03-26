const socket = io();
let peerConnection;
let dataChannel;
let otherPeerId = null;
let otherPeerName = "Unknown Device";
let isDataChannelOpen = false; 

// --- 1. Device Naming & Setup ---
const adjectives = ['Office', 'Desk', 'Fast', 'Smart', 'Pro', 'Local'];
const types = ['PC', 'Mac', 'Phone', 'Tab', 'Host', 'Node'];
const myName = `${adjectives[Math.floor(Math.random() * adjectives.length)]}-${types[Math.floor(Math.random() * types.length)]}-${Math.floor(Math.random() * 99)}`;
document.getElementById('my-device-name').innerText = myName;

const configuration = { iceServers: [{ urls: 'stun:stun.l.google.com:19302' }] };

// --- UI Elements ---
const statusText = document.getElementById('status');
const statusDot = document.getElementById('status-dot');
const statusPing = document.getElementById('status-ping');
const dropZone = document.getElementById('drop-zone'); 
const fileInput = document.getElementById('file-input');
const transfersContainer = document.getElementById('transfers-container');

// Helper functions
function formatBytes(bytes) {
    if (bytes === 0) return '0 Bytes';
    const k = 1024;
    const sizes = ['Bytes', 'KB', 'MB', 'GB'];
    const i = Math.floor(Math.log(bytes) / Math.log(k));
    return parseFloat((bytes / Math.pow(k, i)).toFixed(2)) + ' ' + sizes[i];
}

function updateStatus(message, state) {
    statusText.innerText = message;
    if (state === 'waiting') {
        statusDot.className = "relative inline-flex rounded-full h-2.5 w-2.5 bg-slate-400";
        statusPing.className = "animate-ping absolute inline-flex h-full w-full rounded-full bg-slate-400 opacity-75";
        statusPing.classList.remove('hidden');
    } else if (state === 'connecting') {
        statusDot.className = "relative inline-flex rounded-full h-2.5 w-2.5 bg-yellow-400";
        statusPing.className = "animate-ping absolute inline-flex h-full w-full rounded-full bg-yellow-400 opacity-75";
        statusPing.classList.remove('hidden');
    } else if (state === 'ready') {
        statusDot.className = "relative inline-flex rounded-full h-2.5 w-2.5 bg-green-500";
        statusPing.classList.add('hidden'); 
    }
}

// --- Dynamic UI Generation for Simultaneous Transfers ---
function createTransferCard(id, titleText, fileName, fileSize, isUpload) {
    const card = document.createElement('div');
    card.className = "reveal bg-slate-50 border border-slate-100 p-4 rounded-2xl relative overflow-hidden";
    card.id = `transfer-${id}`;

    const iconColor = isUpload ? 'text-blue-500' : 'text-fuchsia-500';
    const waveColor = isUpload ? 'bg-blue-100' : 'bg-fuchsia-100';
    const barColor = isUpload ? 'bg-blue-500' : 'bg-fuchsia-500';

    card.innerHTML = `
        <div class="wave-bg absolute inset-0 opacity-50 data-wave hidden" style="background: linear-gradient(90deg, transparent 0%, ${isUpload ? '#dbeafe' : '#fae8ff'} 50%, transparent 100%); background-size: 200% 100%;"></div>
        <div class="relative z-10">
            <p class="text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-2">${titleText}</p>
            <div class="flex items-center space-x-3 mb-3">
                <div class="bg-white p-2 rounded-xl shadow-sm ${iconColor}">
                    <svg class="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="${isUpload ? 'M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-8l-4-4m0 0L8 8m4-4v12' : 'M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4'}"></path>
                    </svg>
                </div>
                <div class="flex-1 min-w-0">
                    <p class="text-sm font-semibold text-slate-800 truncate">${fileName}</p>
                    <p class="text-xs text-slate-500">${fileSize}</p>
                </div>
            </div>
            <div class="w-full bg-slate-200 rounded-full h-1.5 mb-2 overflow-hidden">
                <div class="progress-bar ${barColor} h-1.5 rounded-full w-0 transition-all duration-200"></div>
            </div>
            <p class="status-text text-xs font-medium text-slate-500">Connecting...</p>
            <div class="action-container mt-3 hidden"></div>
        </div>
    `;
    
    // Prepend so newest is always at the top
    transfersContainer.prepend(card);

    return {
        updateProgress: (percent, text) => {
            card.querySelector('.progress-bar').style.width = `${percent}%`;
            card.querySelector('.status-text').innerText = text;
            card.querySelector('.wave-bg').classList.remove('hidden');
        },
        complete: (successText, downloadUrl = null, downloadName = null) => {
            card.querySelector('.wave-bg').classList.add('hidden');
            card.querySelector('.progress-bar').classList.replace(barColor, 'bg-green-500');
            const statusEl = card.querySelector('.status-text');
            statusEl.innerText = successText;
            statusEl.classList.replace('text-slate-500', 'text-green-600');
            
            if (downloadUrl) {
                const actionContainer = card.querySelector('.action-container');
                actionContainer.classList.remove('hidden');
                actionContainer.innerHTML = `
                    <a href="${downloadUrl}" download="${downloadName}" class="bg-slate-800 hover:bg-black text-white text-xs font-semibold py-2 px-4 rounded-lg block text-center transition-colors">
                        Save File
                    </a>
                `;
            }
        }
    };
}

// --- 2. Signaling & Connection ---
socket.on('connect', () => socket.emit('register', myName));

socket.on('peer-joined', async (data) => {
    otherPeerId = data.id;
    otherPeerName = data.name;
    updateStatus(`Found ${otherPeerName}`, 'connecting');
    createPeerConnection(true);
});

socket.on('signal', async (data) => {
    otherPeerId = data.from;
    if (data.name) otherPeerName = data.name;
    
    if (!peerConnection) {
        updateStatus(`Found ${otherPeerName}`, 'connecting');
        createPeerConnection(false);
    }

    try {
        if (data.signal.type === 'offer') {
            await peerConnection.setRemoteDescription(new RTCSessionDescription(data.signal));
            const answer = await peerConnection.createAnswer();
            await peerConnection.setLocalDescription(answer);
            socket.emit('signal', { to: otherPeerId, signal: peerConnection.localDescription });
        } else if (data.signal.type === 'answer') {
            await peerConnection.setRemoteDescription(new RTCSessionDescription(data.signal));
        } else if (data.signal.candidate) {
            await peerConnection.addIceCandidate(new RTCIceCandidate(data.signal));
        }
    } catch (err) {
        console.error('Error handling signal:', err);
    }
});

socket.on('peer-left', () => {
    otherPeerId = null;
    otherPeerName = "Unknown Device";
    isDataChannelOpen = false;
    updateStatus("Waiting for device...", 'waiting');
    if (peerConnection) { peerConnection.close(); peerConnection = null; }
});

function createPeerConnection(isInitiator) {
    peerConnection = new RTCPeerConnection(configuration);
    peerConnection.onicecandidate = (event) => {
        if (event.candidate) socket.emit('signal', { to: otherPeerId, signal: event.candidate });
    };

    if (isInitiator) {
        dataChannel = peerConnection.createDataChannel('fileTransfer');
        setupDataChannel(dataChannel);
        peerConnection.createOffer().then(offer => peerConnection.setLocalDescription(offer))
            .then(() => socket.emit('signal', { to: otherPeerId, signal: peerConnection.localDescription }));
    } else {
        peerConnection.ondatachannel = (event) => {
            dataChannel = event.channel;
            setupDataChannel(dataChannel);
        };
    }
}

// --- 3. Advanced Receiver Logic ---
let receivedBuffers = [];
let receivingMetadata = null;
let receivedBytes = 0;
let currentReceiveCard = null;

function setupDataChannel(channel) {
    channel.binaryType = 'arraybuffer';

    const handleChannelReady = () => {
        isDataChannelOpen = true;
        updateStatus(`Connected to ${otherPeerName}`, 'ready');
    };

    if (channel.readyState === 'open') handleChannelReady(); 
    else channel.onopen = handleChannelReady; 
    
    channel.onclose = () => isDataChannelOpen = false;

    channel.onmessage = (event) => {
        if (typeof event.data === 'string') {
            // New incoming file metadata
            receivingMetadata = JSON.parse(event.data);
            receivedBuffers = [];
            receivedBytes = 0;
            
            // Create a brand new dynamic UI card for this specific incoming file
            currentReceiveCard = createTransferCard(
                Date.now(), 
                `Receiving from ${otherPeerName}`, 
                receivingMetadata.name, 
                formatBytes(receivingMetadata.size), 
                false
            );
        } else {
            // Receiving binary chunks
            receivedBuffers.push(event.data);
            receivedBytes += event.data.byteLength;
            
            if (currentReceiveCard) {
                const percent = Math.min(100, Math.round((receivedBytes / receivingMetadata.size) * 100));
                currentReceiveCard.updateProgress(percent, `Downloading... ${percent}%`);
            }
            
            if (receivedBytes === receivingMetadata.size) {
                const blob = new Blob(receivedBuffers, { type: receivingMetadata.type });
                const url = URL.createObjectURL(blob);
                currentReceiveCard.complete("Transfer Complete!", url, receivingMetadata.name);
                currentReceiveCard = null; // Reset pointer so we are ready for the next file
            }
        }
    };
}

// --- 4. Advanced Sender Logic (Buffer Controlled) ---
dropZone.addEventListener('click', () => fileInput.click());
dropZone.addEventListener('dragover', (e) => { e.preventDefault(); dropZone.classList.add('border-blue-500', 'bg-blue-50'); });
dropZone.addEventListener('dragleave', () => dropZone.classList.remove('border-blue-500', 'bg-blue-50'));
dropZone.addEventListener('drop', (e) => {
    e.preventDefault();
    dropZone.classList.remove('border-blue-500', 'bg-blue-50');
    if (e.dataTransfer.files.length > 0) handleFileSend(e.dataTransfer.files[0]);
});
fileInput.addEventListener('change', (e) => {
    if (e.target.files.length > 0) handleFileSend(e.target.files[0]);
    fileInput.value = ""; 
});

function handleFileSend(file) {
    if (!isDataChannelOpen || !dataChannel || dataChannel.readyState !== 'open') {
        alert(`Please wait for a device to connect first.`);
        return;
    }

    // Create a dynamic UI card for this specific upload
    const uploadCard = createTransferCard(
        Date.now(), 
        `Sending to ${otherPeerName}`, 
        file.name, 
        formatBytes(file.size), 
        true
    );

    // Send Metadata
    dataChannel.send(JSON.stringify({
        name: file.name,
        size: file.size,
        type: file.type
    }));

    // Advanced Chunking with Buffer Control
    const chunkSize = 16384; 
    let offset = 0;
    const reader = new FileReader();

    const readNextChunk = () => {
        const slice = file.slice(offset, offset + chunkSize);
        reader.readAsArrayBuffer(slice);
    };

    reader.onload = (e) => {
        // IMPORTANT: Prevent buffer overflow on large files
        if (dataChannel.bufferedAmount > 1024 * 1024) { // If buffer is > 1MB
            setTimeout(() => { reader.onload(e); }, 50); // Wait 50ms and try again
            return;
        }

        dataChannel.send(e.target.result);
        offset += e.target.result.byteLength;
        
        const percent = Math.min(100, Math.round((offset / file.size) * 100));
        uploadCard.updateProgress(percent, `Uploading... ${percent}%`);
        
        if (offset < file.size) {
            readNextChunk(); 
        } else {
            uploadCard.complete("Sent successfully!");
        }
    };

    readNextChunk();
}