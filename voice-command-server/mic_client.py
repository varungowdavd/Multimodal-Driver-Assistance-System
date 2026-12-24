"""Optional stationary five-second microphone demo. Audio is held in memory."""
import argparse
import io
import wave
import httpx


def main():
    parser = argparse.ArgumentParser(description="DriveSense stationary microphone demo")
    parser.add_argument("--url", default="http://127.0.0.1:8002")
    parser.add_argument("--language", choices=("auto", "en", "kn", "hi"), default="auto")
    parser.add_argument("--device", type=int, default=None)
    parser.add_argument("--list-devices", action="store_true")
    args = parser.parse_args()
    import sounddevice as sd
    if args.list_devices:
        print(sd.query_devices())
        return
    try:
        with httpx.Client(base_url=args.url.rstrip("/"), timeout=180) as client:
            client.get("/health").raise_for_status()
            if input("Stationary test only; consent to microphone recording? Type YES: ") != "YES":
                print("Cancelled")
                return
            info = sd.query_devices(args.device, "input")
            rate = int(info["default_samplerate"])
            if not 8000 <= rate <= 48000:
                rate = 16000
            print("Speak one command now (5 seconds)...", flush=True)
            recording = sd.rec(int(rate * 5), samplerate=rate, channels=1,
                               dtype="int16", device=args.device)
            sd.wait()
            buffer = io.BytesIO()
            with wave.open(buffer, "wb") as wav:
                wav.setnchannels(1)
                wav.setsampwidth(2)
                wav.setframerate(rate)
                wav.writeframes(recording.astype("<i2", copy=False).tobytes())
            print("Transcribing locally; the first request may download the speech model.", flush=True)
            result = client.post("/audio", data={"language": args.language}, files={"file": ("command.wav", buffer.getvalue(), "audio/wav")})
            if result.is_error:
                print(result.status_code, result.text)
                return
            for key, value in result.json().items():
                print(f"{key}: {value}")
    except KeyboardInterrupt:
        print("Cancelled")
    except (httpx.HTTPError, sd.PortAudioError, ValueError) as exc:
        print("Microphone or voice server error:", exc)
    finally:
        sd.stop()


if __name__ == "__main__":
    main()
