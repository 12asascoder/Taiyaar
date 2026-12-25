"""The speech-to-text worker behind Taiyaar: loads the model once, then answers one WAV path per line.

In:  a path to a 16 kHz mono 16-bit WAV file, one per line.
Out: {"ready": true} after loading, then {"text": ...} or {"error": ...} per line.
It never downloads anything: get the model first (see README). --check exits 0 only if it could run.
"""
import json
import os
import sys
import wave

os.environ["HF_HUB_OFFLINE"] = "1"  # no network, ever, from the server process
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from transcribe import MODEL_NAME, TARGET_RATE  # noqa: E402


def read_wav(path):
    import numpy as np
    with wave.open(path, "rb") as w:
        if (w.getnchannels(), w.getsampwidth(), w.getframerate()) != (1, 2, TARGET_RATE):
            raise ValueError("expected 16 kHz mono 16-bit audio")
        return np.frombuffer(w.readframes(w.getnframes()), dtype="<i2").astype(np.float32) / 32768.0


def load():
    from transformers import pipeline
    return pipeline("automatic-speech-recognition", model=MODEL_NAME, device="cpu", chunk_length_s=30)


def check():
    """Raises unless the library and the files the model needs are already on this machine."""
    from huggingface_hub import try_to_load_from_cache
    import transformers  # noqa: F401
    for name in ("config.json", "model.safetensors", "tokenizer.json", "preprocessor_config.json"):
        if not isinstance(try_to_load_from_cache(MODEL_NAME, name), str):
            raise FileNotFoundError(f"{name} is not downloaded")


def main():
    if "--check" in sys.argv:
        return check()
    model = load()
    print(json.dumps({"ready": True}), flush=True)
    for line in sys.stdin:
        try:
            result = model({"raw": read_wav(line.strip()), "sampling_rate": TARGET_RATE})
            print(json.dumps({"text": result["text"].strip()}), flush=True)
        except Exception as error:  # one bad file must not stop the worker
            print(json.dumps({"error": str(error)[:200]}), flush=True)


if __name__ == "__main__":
    main()
