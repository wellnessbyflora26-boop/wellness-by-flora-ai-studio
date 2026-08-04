import base64
import os
import re
import uuid
from pathlib import Path

from dotenv import load_dotenv
from flask import Flask, jsonify, render_template, request
from moviepy.editor import AudioFileClip, ImageClip, concatenate_videoclips
from openai import OpenAI
from PIL import Image

load_dotenv()
BASE = Path(__file__).resolve().parent
STATIC = BASE / "static"
OUT = STATIC / "generated"
for folder in (OUT / "audio", OUT / "images", OUT / "videos"):
    folder.mkdir(parents=True, exist_ok=True)

if not hasattr(Image, "ANTIALIAS"):
    Image.ANTIALIAS = Image.Resampling.LANCZOS

app = Flask(__name__)


def client():
    key = os.getenv("OPENAI_API_KEY")
    if not key or key.startswith("your_"):
        raise RuntimeError("Add your OpenAI API key to the .env file.")
    return OpenAI(api_key=key)


@app.get("/")
def home():
    return render_template("index.html")


@app.post("/api/create")
def create():
    idea = (request.get_json(silent=True) or {}).get("idea", "").strip()
    if not idea:
        return jsonify(ok=False, error="Write a wellness video idea first."), 400
    try:
        ai = client()
        response = ai.chat.completions.create(
            model="gpt-4.1-mini",
            messages=[
                {"role": "system", "content": "Write warm, accurate 35-second wellness video narrations. Avoid medical claims. Return only narration."},
                {"role": "user", "content": idea},
            ],
        )
        script = response.choices[0].message.content.strip()
        job = uuid.uuid4().hex
        audio_path = OUT / "audio" / f"{job}.mp3"
        with ai.audio.speech.with_streaming_response.create(
            model="gpt-4o-mini-tts", voice="coral", input=script,
            instructions="Warm, calm, encouraging wellness narrator.", response_format="mp3"
        ) as audio:
            audio.stream_to_file(audio_path)

        sentences = [s.strip() for s in re.split(r"(?<=[.!?])\s+", script) if s.strip()]
        scene_prompts = [sentences[i % len(sentences)] for i in range(4)]
        image_paths = []
        for number, scene in enumerate(scene_prompts, 1):
            prompt = f"Premium wellness editorial photograph, vertical composition, natural daylight, calm beautiful lifestyle scene, no words or typography. Scene: {scene}"
            image = ai.images.generate(model="gpt-image-1", prompt=prompt, size="1024x1536", quality="medium")
            path = OUT / "images" / f"{job}_{number}.png"
            path.write_bytes(base64.b64decode(image.data[0].b64_json))
            image_paths.append(path)

        narration = AudioFileClip(str(audio_path))
        duration = narration.duration / len(image_paths)
        clips = []
        for path in image_paths:
            clip = ImageClip(str(path)).set_duration(duration)
            scale = max(720 / clip.w, 1280 / clip.h)
            clip = clip.resize(scale).crop(x_center=clip.w / 2, y_center=clip.h / 2, width=720, height=1280)
            clips.append(clip)
        video_path = OUT / "videos" / f"{job}.mp4"
        video = concatenate_videoclips(clips, method="compose").set_audio(narration)
        video.write_videofile(str(video_path), fps=24, codec="libx264", audio_codec="aac", logger=None)
        video.close(); narration.close()
        for clip in clips: clip.close()
        return jsonify(ok=True, script=script, video=f"generated/videos/{video_path.name}")
    except Exception as exc:
        return jsonify(ok=False, error=str(exc)), 500


if __name__ == "__main__":
    app.run(debug=True)
