"""Bounded PCM WAV decoding and local CPU Whisper original-language transcription."""
import io
import math
import wave
from threading import Lock
from multilingual import LANGUAGE_MODES
import numpy as np

MAX_AUDIO_BYTES = 3 * 1024 * 1024
MAX_SECONDS = 12
SAMPLE_RATE = 16000


def decode_wav(data):
    if not data or len(data) > MAX_AUDIO_BYTES:
        raise ValueError("Audio size is invalid")
    try:
        with wave.open(io.BytesIO(data), "rb") as track:
            channels, rate = track.getnchannels(), track.getframerate()
            width, count = track.getsampwidth(), track.getnframes()
            if (channels not in (1, 2) or width != 2 or track.getcomptype() != "NONE"
                    or not 8000 <= rate <= 48000 or not 1 <= count <= MAX_SECONDS*rate):
                raise ValueError("Use 16-bit PCM mono/stereo WAV, 8–48 kHz, up to 12 seconds")
            raw = track.readframes(count)
            if len(raw) != count * channels * width:
                raise ValueError("Truncated WAV")
    except (EOFError, wave.Error, OverflowError) as exc:
        raise ValueError("Invalid PCM WAV file") from exc
    audio = np.frombuffer(raw, dtype="<i2").astype(np.float32).reshape(-1, channels).mean(axis=1) / 32768.0
    if rate != SAMPLE_RATE:
        from scipy.signal import resample_poly
        divisor = math.gcd(rate, SAMPLE_RATE)
        audio = resample_poly(audio, SAMPLE_RATE // divisor, rate // divisor).astype(np.float32)
    if not np.isfinite(audio).all() or audio.size == 0:
        raise ValueError("Invalid waveform")
    return np.clip(audio, -1, 1)


class WhisperTranscriber:
    def __init__(self):
        self.model = None
        self.lock = Lock()

    @property
    def loaded(self):
        return self.model is not None

    def transcribe(self, audio, language="auto"):
        if language not in LANGUAGE_MODES:
            raise ValueError("Unsupported language mode")
        forced = language != "auto"
        with self.lock:
            if not self.loaded:
                from faster_whisper import WhisperModel
                self.model = WhisperModel("base", device="cpu", compute_type="int8")
            segments, info = self.model.transcribe(
                audio, language=language if forced else None, task="transcribe", beam_size=3, vad_filter=True,
                condition_on_previous_text=False,
            )
            text = " ".join(segment.text.strip() for segment in segments).strip()
            probability = None
            if not forced:
                value = float(info.language_probability)
                if math.isfinite(value) and 0 <= value <= 1:
                    probability = value
            return {"text": text, "detected_language": None if forced else info.language,
                    "language_probability": probability,
                    "transcript_language": language if forced else info.language,
                    "language_source": "selected" if forced else "detected"}
