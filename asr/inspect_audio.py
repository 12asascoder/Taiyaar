
import wave
from pathlib import Path


def inspect_audio(file_path):

    path = Path(file_path)

    if not path.exists():
        print("Audio file not found!")
        return

    try:
        with wave.open(str(path), "rb") as audio:

            channels = audio.getnchannels()
            sample_rate = audio.getframerate()
            frames = audio.getnframes()
            sample_width = audio.getsampwidth()

            duration = frames / sample_rate

            print("\n--- TAIYAAR AUDIO REPORT ---")
            print("File:", path.name)
            print("Channels:", channels)
            print("Sample rate:", sample_rate, "Hz")
            print("Bit depth:", sample_width * 8)
            print("Duration:", round(duration, 2), "seconds")

            print("\n--- AUDIO CHECK ---")

            if channels == 1 and sample_rate == 16000:
                print("Audio format is suitable for our target.")
            else:
                print("Audio preprocessing is required.")

    except wave.Error as error:
        print("Invalid WAV audio:", error)


if __name__ == "__main__":

    import argparse

    parser = argparse.ArgumentParser()
    parser.add_argument("audio", help="Path to WAV audio")

    args = parser.parse_args()

    inspect_audio(args.audio)
