# MuLa-UI

A web-based user interface for **heartMuLa** music generation, featuring real-time progress tracking, song history, and audio playback.

![MuLa-UI](https://img.shields.io/badge/UI-MuLa--UI-purple) ![Python](https://img.shields.io/badge/Python-3.10+-blue) ![License](https://img.shields.io/badge/License-MIT-green)

## Features

- 🎵 **Generate Music** - Enter lyrics and style tags to create AI-generated songs
- 📊 **Live Progress** - Real-time progress bar with ETA and frame counter
- 💾 **Song History** - Browse, play, and download all generated songs
- 🎛️ **Device Selection** - Choose between CPU or GPU (CUDA)
- 📈 **GPU Monitoring** - Live GPU memory, utilization, and temperature display
- 🎨 **Modern UI** - Dark theme with responsive design

## Requirements

- Python 3.10+
- [heartlib](https://github.com/HeartMuLa/heartlib) installed with model checkpoints
- CUDA (optional, for GPU acceleration)

## Installation

1. **Clone heartlib and download model checkpoints first:**
   ```bash
   git clone https://github.com/HeartMuLa/heartlib.git
   cd heartlib
   # Follow heartlib README to download checkpoints to ./ckpt
   pip install -e .
   ```

2. **Clone MuLa-UI alongside heartlib:**
   ```bash
   cd ..  # Go to parent directory
   git clone https://github.com/NYOGamesCOM/mula-ui.git
   ```

3. **Install MuLa-UI dependencies:**
   ```bash
   cd mula-ui
   pip install -r requirements.txt
   ```

4. **Configure the model path** (if needed):
   
   Edit `app.py` line 26 to point to your heartlib checkpoint location:
   ```python
   MODEL_PATH = Path(__file__).parent.parent / "heartlib" / "ckpt"
   ```

## Usage

1. **Start the server:**
   ```bash
   python app.py
   ```

2. **Open your browser:**
   ```
   http://localhost:8080
   ```

3. **Generate music:**
   - Enter a song name
   - Add style/tags (e.g., "upbeat pop, energetic")
   - Write lyrics using structure tags: `[Verse]`, `[Chorus]`, `[Bridge]`, etc.
   - Select device (CPU recommended for 3B model on 8GB GPU)
   - Click "Generate Music"

## Project Structure

```
mula-ui/
├── app.py              # FastAPI backend server
├── requirements.txt    # Python dependencies
├── static/
│   ├── index.html      # Main UI
│   ├── styles.css      # Styling
│   └── app.js          # Frontend logic
├── outputs/            # Generated audio files (auto-created)
└── songs.db            # Song history database (auto-created)
```

## Configuration

| Setting | Location | Default |
|---------|----------|---------|
| Port | `app.py` line 291 | 8080 |
| Model path | `app.py` line 26 | `../heartlib/ckpt` |
| Default device | `index.html` | CPU |

## Notes

- **3B Model**: Requires ~10-12GB VRAM. Use CPU mode on 8GB GPUs.
- **CPU Generation**: Slower but works reliably without OOM errors.
- **First generation** takes longer as the model loads into memory.

## Troubleshooting

| Error | Solution |
|-------|----------|
| `CUDA out of memory` | Switch to CPU mode or close other GPU apps |
| `Module not found: heartlib` | Install heartlib: `pip install -e ../heartlib` |
| `Checkpoint not found` | Verify `MODEL_PATH` in app.py points to correct location |
| `Port already in use` | Change port in app.py or kill existing process |

## License

MIT License - See [LICENSE](LICENSE) for details.

## Credits

- **heartMuLa** - The underlying music generation model
- Built as a frontend for [heartlib](https://github.com/HeartMuLa/heartlib)
