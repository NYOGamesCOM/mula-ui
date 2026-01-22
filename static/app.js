/**
 * HeartLib Music Generator - Frontend Application
 */

const API_BASE = '/api';

// State
let currentSongId = null;
let pollInterval = null;
let gpuPollInterval = null;

// DOM Elements
const views = document.querySelectorAll('.view');
const navItems = document.querySelectorAll('.nav-item');
const generateForm = document.getElementById('generate-form');
const generateBtn = document.getElementById('generate-btn');
const songsList = document.getElementById('songs-list');
const emptyState = document.getElementById('empty-state');
const progressModal = document.getElementById('progress-modal');
const generationStatus = document.getElementById('generation-status');
const modelStatus = document.getElementById('model-status');

// Audio Player Elements
const audioPlayer = document.getElementById('audio-player');
const playBtn = document.getElementById('play-btn');
const playIcon = document.getElementById('play-icon');
const pauseIcon = document.getElementById('pause-icon');
const playerTitle = document.getElementById('player-title');
const playerTags = document.getElementById('player-tags');
const timeCurrent = document.getElementById('time-current');
const timeTotal = document.getElementById('time-total');
const progressBar = document.getElementById('progress-bar');
const progressFill = document.getElementById('progress-fill');
const downloadBtn = document.getElementById('download-btn');

// Sliders
const durationSlider = document.getElementById('duration-slider');
const durationValue = document.getElementById('duration-value');
const temperatureSlider = document.getElementById('temperature');
const tempValue = document.getElementById('temp-value');
const topkSlider = document.getElementById('topk');
const topkValue = document.getElementById('topk-value');
const cfgSlider = document.getElementById('cfg-scale');
const cfgValue = document.getElementById('cfg-value');

// Initialize
document.addEventListener('DOMContentLoaded', () => {
    initNavigation();
    initSliders();
    initForm();
    initAudioPlayer();
    loadSongs();
    updateModelStatus();
});

// Navigation
function initNavigation() {
    navItems.forEach(item => {
        item.addEventListener('click', () => {
            const viewName = item.dataset.view;
            switchView(viewName);
        });
    });
}

function switchView(viewName) {
    navItems.forEach(item => {
        item.classList.toggle('active', item.dataset.view === viewName);
    });

    views.forEach(view => {
        view.classList.toggle('active', view.id === `${viewName}-view`);
    });

    if (viewName === 'history') {
        loadSongs();
    }
}

// Sliders
function initSliders() {
    durationSlider.addEventListener('input', () => {
        durationValue.textContent = durationSlider.value;
    });

    temperatureSlider.addEventListener('input', () => {
        tempValue.textContent = parseFloat(temperatureSlider.value).toFixed(1);
    });

    topkSlider.addEventListener('input', () => {
        topkValue.textContent = topkSlider.value;
    });

    cfgSlider.addEventListener('input', () => {
        cfgValue.textContent = parseFloat(cfgSlider.value).toFixed(1);
    });
}

// Toggle Advanced Settings
function toggleAdvanced() {
    const settings = document.getElementById('advanced-settings');
    settings.classList.toggle('collapsed');
}
window.toggleAdvanced = toggleAdvanced;

// Form Submission
function initForm() {
    generateForm.addEventListener('submit', async (e) => {
        e.preventDefault();

        const request = {
            name: document.getElementById('song-name').value,
            lyrics: document.getElementById('song-lyrics').value,
            tags: document.getElementById('song-tags').value,
            duration_ms: parseInt(durationSlider.value) * 1000,
            version: document.getElementById('model-version').value,
            device: document.getElementById('device-select').value,
            temperature: parseFloat(temperatureSlider.value),
            topk: parseInt(topkSlider.value),
            cfg_scale: parseFloat(cfgSlider.value)
        };

        try {
            generateBtn.disabled = true;
            showProgressModal();

            const response = await fetch(`${API_BASE}/generate`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(request)
            });

            if (!response.ok) {
                throw new Error('Failed to start generation');
            }

            const data = await response.json();
            currentSongId = data.id;

            // Start polling for status
            startStatusPolling(data.id);

        } catch (error) {
            console.error('Generation error:', error);
            hideProgressModal();
            generateBtn.disabled = false;
            alert('Failed to start generation: ' + error.message);
        }
    });
}

// Status Polling
function startStatusPolling(songId) {
    if (pollInterval) {
        clearInterval(pollInterval);
    }

    pollInterval = setInterval(async () => {
        try {
            const response = await fetch(`${API_BASE}/songs/${songId}/status`);
            const data = await response.json();

            generationStatus.textContent = getStatusMessage(data.status, data.stage_name);

            // Update progress bar
            if (data.progress !== undefined) {
                document.getElementById('generation-progress-fill').style.width = `${data.progress}%`;
                document.getElementById('progress-percent').textContent = `${data.progress}%`;
            }

            // Update stage
            if (data.stage_name) {
                document.getElementById('progress-stage').textContent = data.stage_name;
            }

            // Update frames
            if (data.frames_done !== undefined && data.frames_total !== undefined) {
                document.getElementById('progress-frames').textContent =
                    `${data.frames_done} / ${data.frames_total} frames`;
            }

            // Update ETA
            if (data.eta_seconds !== undefined && data.eta_seconds !== null) {
                document.getElementById('progress-eta').textContent =
                    `ETA: ${formatEta(data.eta_seconds)}`;
            } else if (data.stage === 'loading') {
                document.getElementById('progress-eta').textContent = 'Loading model...';
            }

            if (data.status === 'completed') {
                clearInterval(pollInterval);
                hideProgressModal();
                generateBtn.disabled = false;

                // Reset form
                generateForm.reset();
                durationValue.textContent = '30';

                // Load the new song
                const song = await fetchSong(songId);
                if (song) {
                    playSong(song);
                    switchView('history');
                }
            } else if (data.status === 'error') {
                clearInterval(pollInterval);
                hideProgressModal();
                generateBtn.disabled = false;
                alert('Generation failed: ' + (data.error || 'Unknown error'));
            }
        } catch (error) {
            console.error('Status poll error:', error);
        }
    }, 1000); // Poll every 1 second for smoother progress
}

function getStatusMessage(status, stageName) {
    if (stageName) {
        return stageName + '...';
    }
    switch (status) {
        case 'pending': return 'Queued for generation...';
        case 'generating': return 'Generating music...';
        case 'completed': return 'Generation complete!';
        case 'error': return 'Generation failed.';
        default: return 'Processing...';
    }
}

function formatEta(seconds) {
    if (seconds < 60) {
        return `${seconds}s`;
    } else if (seconds < 3600) {
        const mins = Math.floor(seconds / 60);
        const secs = seconds % 60;
        return `${mins}m ${secs}s`;
    } else {
        const hours = Math.floor(seconds / 3600);
        const mins = Math.floor((seconds % 3600) / 60);
        return `${hours}h ${mins}m`;
    }
}

// Progress Modal
function showProgressModal() {
    progressModal.classList.add('active');
    generationStatus.textContent = 'Starting generation...';
    startGpuPolling();
}

function hideProgressModal() {
    progressModal.classList.remove('active');
    stopGpuPolling();
}

// GPU Stats Polling
function startGpuPolling() {
    // Hide panel if using CPU
    const device = document.getElementById('device-select').value;
    const gpuPanel = document.getElementById('gpu-stats-panel');

    if (device === 'cpu') {
        gpuPanel.style.display = 'none';
        return;
    }

    gpuPanel.style.display = 'block';
    updateGpuStats(); // Initial update

    gpuPollInterval = setInterval(updateGpuStats, 1000);
}

function stopGpuPolling() {
    if (gpuPollInterval) {
        clearInterval(gpuPollInterval);
        gpuPollInterval = null;
    }
}

async function updateGpuStats() {
    try {
        const response = await fetch(`${API_BASE}/gpu-stats`);
        const stats = await response.json();

        if (!stats.available) {
            document.getElementById('gpu-stats-panel').style.display = 'none';
            return;
        }

        // Update GPU name
        document.getElementById('gpu-name').textContent = stats.name;

        // Update memory
        const memoryPercent = (stats.memory_used / stats.memory_total) * 100;
        document.getElementById('gpu-memory-fill').style.width = `${memoryPercent}%`;
        document.getElementById('gpu-memory-fill').classList.toggle('high', memoryPercent > 80);
        document.getElementById('gpu-memory-value').textContent =
            `${stats.memory_used} / ${stats.memory_total} MB`;

        // Update utilization
        document.getElementById('gpu-util-fill').style.width = `${stats.utilization}%`;
        document.getElementById('gpu-util-fill').classList.toggle('high', stats.utilization > 80);
        document.getElementById('gpu-util-value').textContent = `${stats.utilization}%`;

        // Update temperature
        const tempEl = document.getElementById('gpu-temp-value');
        tempEl.textContent = stats.temperature;
        tempEl.classList.remove('hot', 'critical');
        if (stats.temperature >= 80) {
            tempEl.classList.add('critical');
        } else if (stats.temperature >= 70) {
            tempEl.classList.add('hot');
        }
    } catch (error) {
        console.error('GPU stats error:', error);
    }
}

// Load Songs
async function loadSongs() {
    try {
        const response = await fetch(`${API_BASE}/songs`);
        const songs = await response.json();

        if (songs.length === 0) {
            songsList.innerHTML = '';
            emptyState.style.display = 'block';
        } else {
            emptyState.style.display = 'none';
            renderSongs(songs);
        }
    } catch (error) {
        console.error('Failed to load songs:', error);
    }
}

function renderSongs(songs) {
    songsList.innerHTML = songs.map(song => `
        <div class="song-card" data-id="${song.id}" onclick="handleSongClick('${song.id}')">
            <div class="song-card-header">
                <div>
                    <div class="song-title">${escapeHtml(song.name)}</div>
                    <div class="song-tags">${escapeHtml(song.tags)}</div>
                </div>
                <span class="song-status ${song.status}">${song.status}</span>
            </div>
            <div class="song-meta">
                <span>${formatDuration(song.duration_ms / 1000)}</span>
                <span>${formatDate(song.created_at)}</span>
                <div class="song-actions">
                    ${song.status === 'completed' ? `
                        <button class="song-action-btn" onclick="event.stopPropagation(); downloadSong('${song.id}', '${escapeHtml(song.name)}')" title="Download">
                            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                                <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/>
                                <polyline points="7 10 12 15 17 10"/>
                                <line x1="12" y1="15" x2="12" y2="3"/>
                            </svg>
                        </button>
                    ` : ''}
                    <button class="song-action-btn delete" onclick="event.stopPropagation(); deleteSong('${song.id}')" title="Delete">
                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                            <polyline points="3 6 5 6 21 6"/>
                            <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/>
                        </svg>
                    </button>
                </div>
            </div>
        </div>
    `).join('');
}

async function handleSongClick(songId) {
    const song = await fetchSong(songId);
    if (song && song.status === 'completed') {
        playSong(song);
    }
}
window.handleSongClick = handleSongClick;

async function fetchSong(songId) {
    try {
        const response = await fetch(`${API_BASE}/songs/${songId}`);
        return await response.json();
    } catch (error) {
        console.error('Failed to fetch song:', error);
        return null;
    }
}

async function deleteSong(songId) {
    if (!confirm('Are you sure you want to delete this song?')) {
        return;
    }

    try {
        const response = await fetch(`${API_BASE}/songs/${songId}`, {
            method: 'DELETE'
        });

        if (response.ok) {
            loadSongs();

            // Stop playback if this song was playing
            if (currentSongId === songId) {
                audioPlayer.pause();
                audioPlayer.src = '';
                currentSongId = null;
                resetPlayer();
            }
        }
    } catch (error) {
        console.error('Failed to delete song:', error);
    }
}
window.deleteSong = deleteSong;

async function downloadSong(songId, name) {
    const link = document.createElement('a');
    link.href = `${API_BASE}/songs/${songId}/audio`;
    link.download = `${name}.mp3`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
}
window.downloadSong = downloadSong;

// Audio Player
function initAudioPlayer() {
    playBtn.addEventListener('click', togglePlayback);

    audioPlayer.addEventListener('timeupdate', () => {
        const progress = (audioPlayer.currentTime / audioPlayer.duration) * 100;
        progressFill.style.width = `${progress}%`;
        timeCurrent.textContent = formatTime(audioPlayer.currentTime);
    });

    audioPlayer.addEventListener('loadedmetadata', () => {
        timeTotal.textContent = formatTime(audioPlayer.duration);
    });

    audioPlayer.addEventListener('ended', () => {
        playIcon.style.display = 'block';
        pauseIcon.style.display = 'none';
    });

    audioPlayer.addEventListener('play', () => {
        playIcon.style.display = 'none';
        pauseIcon.style.display = 'block';
    });

    audioPlayer.addEventListener('pause', () => {
        playIcon.style.display = 'block';
        pauseIcon.style.display = 'none';
    });

    progressBar.addEventListener('click', (e) => {
        if (!audioPlayer.src) return;
        const rect = progressBar.getBoundingClientRect();
        const pos = (e.clientX - rect.left) / rect.width;
        audioPlayer.currentTime = pos * audioPlayer.duration;
    });

    downloadBtn.addEventListener('click', () => {
        if (currentSongId) {
            const link = document.createElement('a');
            link.href = `${API_BASE}/songs/${currentSongId}/audio`;
            link.download = `${playerTitle.textContent}.mp3`;
            document.body.appendChild(link);
            link.click();
            document.body.removeChild(link);
        }
    });
}

function playSong(song) {
    currentSongId = song.id;
    audioPlayer.src = `${API_BASE}/songs/${song.id}/audio`;
    audioPlayer.play();

    playerTitle.textContent = song.name;
    playerTags.textContent = song.tags;
    playBtn.disabled = false;
    downloadBtn.disabled = false;
}

function togglePlayback() {
    if (audioPlayer.paused) {
        audioPlayer.play();
    } else {
        audioPlayer.pause();
    }
}

function resetPlayer() {
    playerTitle.textContent = 'No song playing';
    playerTags.textContent = '';
    timeCurrent.textContent = '0:00';
    timeTotal.textContent = '0:00';
    progressFill.style.width = '0%';
    playBtn.disabled = true;
    downloadBtn.disabled = true;
    playIcon.style.display = 'block';
    pauseIcon.style.display = 'none';
}

// Model Status
async function updateModelStatus() {
    // The model loads on first generation, so we just show ready
    modelStatus.textContent = 'Ready';
    document.querySelector('.status-dot').classList.add('ready');
}

// Utilities
function formatTime(seconds) {
    if (isNaN(seconds)) return '0:00';
    const mins = Math.floor(seconds / 60);
    const secs = Math.floor(seconds % 60);
    return `${mins}:${secs.toString().padStart(2, '0')}`;
}

function formatDuration(seconds) {
    const mins = Math.floor(seconds / 60);
    const secs = Math.floor(seconds % 60);
    if (mins > 0) {
        return secs > 0 ? `${mins}m ${secs}s` : `${mins}m`;
    }
    return `${secs}s`;
}

function formatDate(isoString) {
    const date = new Date(isoString);
    return date.toLocaleDateString('en-US', {
        month: 'short',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit'
    });
}

function escapeHtml(text) {
    const div = document.createElement('div');
    div.textContent = text;
    return div.innerHTML;
}
