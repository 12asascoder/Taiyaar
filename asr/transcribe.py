
import sys
import time
from pathlib import Path

MODEL_NAME = "distil-whisper/distil-small.en"
TARGET_RATE = 16000


def transcribe_audio(audio_path):
    # imported here so asr/serve.py can use MODEL_NAME without the command-line tool's extra libraries
    import numpy as np
    import soundfile as sf
    import torch
    from scipy.signal import resample_poly
    from transformers import pipeline

    path = Path(audio_path)

    if not path.exists():
        raise FileNotFoundError(f"Audio file not found: {path}")

    # Read audio directly without FFmpeg
    audio, sample_rate = sf.read(path, dtype="float32")

    # Convert stereo to mono if necessary
    if audio.ndim == 2:
        audio = np.mean(audio, axis=1)

    # Resample audio to 16 kHz
    if sample_rate != TARGET_RATE:
        from math import gcd
        common = gcd(sample_rate, TARGET_RATE)
        audio = resample_poly(
            audio,
            TARGET_RATE // common,
            sample_rate // common
        ).astype(np.float32)

    print(f"Audio prepared at {TARGET_RATE} Hz")

    print("Loading speech recognition model...")
    start = time.time()

    device = "cuda:0" if torch.cuda.is_available() else "cpu"

    recognizer = pipeline(
        "automatic-speech-recognition",
        model=MODEL_NAME,
        device=device
    )

    print(f"Model loaded in {time.time() - start:.1f} seconds.")
    print("Transcribing...")

    result = recognizer({
        "raw": audio,
        "sampling_rate": TARGET_RATE
    })

    print("\n--- TAIYAAR TRANSCRIPTION ---")
    print(result["text"])
    print("-----------------------------")

    return result["text"]


if __name__ == "__main__":
    if len(sys.argv) != 2:
        print("Usage: python asr/transcribe.py audio.wav")
        sys.exit(1)

    transcribe_audio(sys.argv[1])
