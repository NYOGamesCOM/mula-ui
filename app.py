"""
HeartLib Music Generation UI - FastAPI Backend
"""
import asyncio
import os
import sys
import uuid
from datetime import datetime
from pathlib import Path
from typing import Optional

import aiosqlite
import torch
from fastapi import FastAPI, HTTPException, BackgroundTasks
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel

# Add heartlib to path
sys.path.insert(0, str(Path(__file__).parent.parent / "heartlib" / "src"))

from heartlib import HeartMuLaGenPipeline

# Configuration
MODEL_PATH = Path(__file__).parent.parent / "heartlib" / "ckpt"
DB_PATH = Path(__file__).parent / "songs.db"
OUTPUTS_DIR = Path(__file__).parent / "outputs"
OUTPUTS_DIR.mkdir(exist_ok=True)

app = FastAPI(title="MuLa-UI - Music Generation Interface")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Global state
pipeline: Optional[HeartMuLaGenPipeline] = None
generation_status = {}


class GenerationRequest(BaseModel):
    name: str
    lyrics: str
    tags: str
    duration_ms: int = 30000
    version: str = "3B"
    device: str = "cuda"  # "cuda" or "cpu"
    temperature: float = 1.0
    topk: int = 50
    cfg_scale: float = 1.5


class Song(BaseModel):
    id: str
    name: str
    lyrics: str
    tags: str
    duration_ms: int
    version: str
    status: str
    created_at: str
    file_path: Optional[str] = None


# Database setup
async def init_db():
    async with aiosqlite.connect(DB_PATH) as db:
        await db.execute("""
            CREATE TABLE IF NOT EXISTS songs (
                id TEXT PRIMARY KEY,
                name TEXT NOT NULL,
                lyrics TEXT NOT NULL,
                tags TEXT NOT NULL,
                duration_ms INTEGER NOT NULL,
                version TEXT NOT NULL,
                status TEXT NOT NULL,
                created_at TEXT NOT NULL,
                file_path TEXT
            )
        """)
        await db.commit()


def get_pipeline(version: str = "3B", device: str = "cuda") -> HeartMuLaGenPipeline:
    global pipeline
    # For simplicity, recreate pipeline if device/version changes
    if pipeline is None:
        # Clear CUDA cache to free memory
        if torch.cuda.is_available():
            torch.cuda.empty_cache()
            torch.cuda.synchronize()
        
        print(f"Loading HeartLib pipeline (version {version}, device {device})...")
        print(f"MODEL_PATH = {MODEL_PATH}")
        print(f"MODEL_PATH exists: {MODEL_PATH.exists()}")
        target_device = torch.device(device if device == "cpu" or torch.cuda.is_available() else "cpu")
        pipeline = HeartMuLaGenPipeline.from_pretrained(
            str(MODEL_PATH),
            device=target_device,
            dtype=torch.float32 if device == "cpu" else torch.bfloat16,
            version=version,
        )
        print("Pipeline loaded!")
    return pipeline


async def generate_music(song_id: str, request: GenerationRequest):
    """Background task for music generation"""
    import time
    
    try:
        # Stage 1: Loading model
        generation_status[song_id] = {
            "status": "generating", 
            "stage": "loading",
            "stage_name": "Loading Model",
            "progress": 0,
            "frames_done": 0,
            "frames_total": 0,
            "eta_seconds": None,
            "started_at": time.time()
        }
        
        pipe = get_pipeline(request.version, request.device)
        output_path = OUTPUTS_DIR / f"{song_id}.mp3"
        
        # Write lyrics and tags to temp files
        lyrics_path = OUTPUTS_DIR / f"{song_id}_lyrics.txt"
        tags_path = OUTPUTS_DIR / f"{song_id}_tags.txt"
        
        lyrics_path.write_text(request.lyrics, encoding="utf-8")
        tags_path.write_text(request.tags, encoding="utf-8")
        
        # Calculate total frames (80ms per frame)
        total_frames = request.duration_ms // 80
        
        # Stage 2: Generating audio
        generation_status[song_id].update({
            "stage": "generating",
            "stage_name": "Generating Audio",
            "progress": 5,
            "frames_total": total_frames,
            "generation_start": time.time()
        })
        
        # Monkey-patch tqdm to capture progress
        original_tqdm = None
        try:
            from tqdm import tqdm as original_tqdm_class
            
            class ProgressTqdm(original_tqdm_class):
                def __init__(self, iterable=None, *args, **kwargs):
                    super().__init__(iterable, *args, **kwargs)
                    self._song_id = song_id
                    
                def update(self, n=1):
                    super().update(n)
                    # Update generation status
                    if self._song_id in generation_status:
                        frames_done = self.n
                        frames_total = self.total or total_frames
                        progress = min(95, 5 + int((frames_done / frames_total) * 90))
                        
                        # Calculate ETA
                        elapsed = time.time() - generation_status[self._song_id].get("generation_start", time.time())
                        if frames_done > 0:
                            eta = (elapsed / frames_done) * (frames_total - frames_done)
                        else:
                            eta = None
                        
                        generation_status[self._song_id].update({
                            "progress": progress,
                            "frames_done": frames_done,
                            "frames_total": frames_total,
                            "eta_seconds": int(eta) if eta else None
                        })
            
            # Temporarily replace tqdm in the pipeline module
            import heartlib.pipelines.music_generation as mg_module
            original_tqdm = mg_module.tqdm
            mg_module.tqdm = ProgressTqdm
            
        except Exception as e:
            print(f"Could not patch tqdm for progress: {e}")
        
        try:
            with torch.no_grad():
                pipe(
                    {"lyrics": str(lyrics_path), "tags": str(tags_path)},
                    max_audio_length_ms=request.duration_ms,
                    save_path=str(output_path),
                    topk=request.topk,
                    temperature=request.temperature,
                    cfg_scale=request.cfg_scale,
                )
        finally:
            # Restore original tqdm
            if original_tqdm:
                import heartlib.pipelines.music_generation as mg_module
                mg_module.tqdm = original_tqdm
        
        # Stage 3: Saving
        generation_status[song_id].update({
            "stage": "saving",
            "stage_name": "Saving Audio",
            "progress": 98
        })
        
        # Clean up temp files
        lyrics_path.unlink(missing_ok=True)
        tags_path.unlink(missing_ok=True)
        
        # Update database
        async with aiosqlite.connect(DB_PATH) as db:
            await db.execute(
                "UPDATE songs SET status = ?, file_path = ? WHERE id = ?",
                ("completed", str(output_path), song_id)
            )
            await db.commit()
        
        total_time = time.time() - generation_status[song_id]["started_at"]
        generation_status[song_id] = {
            "status": "completed", 
            "progress": 100,
            "stage": "complete",
            "stage_name": "Complete",
            "total_time": int(total_time)
        }
        
    except Exception as e:
        print(f"Generation error: {e}")
        generation_status[song_id] = {"status": "error", "error": str(e)}
        async with aiosqlite.connect(DB_PATH) as db:
            await db.execute(
                "UPDATE songs SET status = ? WHERE id = ?",
                ("error", song_id)
            )
            await db.commit()


@app.get("/api/gpu-stats")
async def get_gpu_stats():
    """Get current GPU statistics using nvidia-smi"""
    try:
        import subprocess
        result = subprocess.run(
            ['nvidia-smi', '--query-gpu=memory.used,memory.total,utilization.gpu,temperature.gpu,name', 
             '--format=csv,noheader,nounits'],
            capture_output=True, text=True, timeout=5
        )
        if result.returncode == 0:
            parts = result.stdout.strip().split(', ')
            if len(parts) >= 5:
                return {
                    "available": True,
                    "memory_used": int(parts[0]),
                    "memory_total": int(parts[1]),
                    "utilization": int(parts[2]),
                    "temperature": int(parts[3]),
                    "name": parts[4]
                }
    except Exception as e:
        print(f"GPU stats error: {e}")
    
    return {"available": False}


@app.on_event("startup")
async def startup():
    await init_db()


@app.post("/api/generate")
async def create_generation(request: GenerationRequest, background_tasks: BackgroundTasks):
    song_id = str(uuid.uuid4())
    created_at = datetime.now().isoformat()
    
    async with aiosqlite.connect(DB_PATH) as db:
        await db.execute(
            """INSERT INTO songs (id, name, lyrics, tags, duration_ms, version, status, created_at)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?)""",
            (song_id, request.name, request.lyrics, request.tags, request.duration_ms,
             request.version, "pending", created_at)
        )
        await db.commit()
    
    generation_status[song_id] = {"status": "pending", "progress": 0}
    background_tasks.add_task(generate_music, song_id, request)
    
    return {"id": song_id, "status": "pending"}


@app.get("/api/songs")
async def get_songs():
    async with aiosqlite.connect(DB_PATH) as db:
        db.row_factory = aiosqlite.Row
        cursor = await db.execute(
            "SELECT * FROM songs ORDER BY created_at DESC"
        )
        rows = await cursor.fetchall()
        return [dict(row) for row in rows]


@app.get("/api/songs/{song_id}")
async def get_song(song_id: str):
    async with aiosqlite.connect(DB_PATH) as db:
        db.row_factory = aiosqlite.Row
        cursor = await db.execute("SELECT * FROM songs WHERE id = ?", (song_id,))
        row = await cursor.fetchone()
        if row is None:
            raise HTTPException(status_code=404, detail="Song not found")
        return dict(row)


@app.get("/api/songs/{song_id}/status")
async def get_song_status(song_id: str):
    if song_id in generation_status:
        return generation_status[song_id]
    
    async with aiosqlite.connect(DB_PATH) as db:
        cursor = await db.execute("SELECT status FROM songs WHERE id = ?", (song_id,))
        row = await cursor.fetchone()
        if row is None:
            raise HTTPException(status_code=404, detail="Song not found")
        return {"status": row[0]}


@app.get("/api/songs/{song_id}/audio")
async def get_song_audio(song_id: str):
    async with aiosqlite.connect(DB_PATH) as db:
        cursor = await db.execute("SELECT file_path FROM songs WHERE id = ?", (song_id,))
        row = await cursor.fetchone()
        if row is None or row[0] is None:
            raise HTTPException(status_code=404, detail="Audio not found")
        
        file_path = Path(row[0])
        if not file_path.exists():
            raise HTTPException(status_code=404, detail="Audio file not found")
        
        return FileResponse(file_path, media_type="audio/mpeg", filename=f"{song_id}.mp3")


@app.delete("/api/songs/{song_id}")
async def delete_song(song_id: str):
    async with aiosqlite.connect(DB_PATH) as db:
        cursor = await db.execute("SELECT file_path FROM songs WHERE id = ?", (song_id,))
        row = await cursor.fetchone()
        if row is None:
            raise HTTPException(status_code=404, detail="Song not found")
        
        if row[0]:
            Path(row[0]).unlink(missing_ok=True)
        
        await db.execute("DELETE FROM songs WHERE id = ?", (song_id,))
        await db.commit()
    
    if song_id in generation_status:
        del generation_status[song_id]
    
    return {"status": "deleted"}


# Serve static files
app.mount("/", StaticFiles(directory=Path(__file__).parent / "static", html=True), name="static")


if __name__ == "__main__":
    import uvicorn
    uvicorn.run(app, host="0.0.0.0", port=8080)
