# Phase 3 — Local voice-command intelligence

This new independent FastAPI service follows the team's proposed architecture: Whisper speech recognition, 384-dimensional MiniLM embeddings and logistic regression intent classification. It preserves the original research notebooks. The output is a description of a possible action, never real vehicle control.

## Six supported commands

| Intent | Example |
|---|---|
| volume_up | Increase the volume |
| volume_down | Decrease the volume |
| play_music | Play music |
| pause_music | Pause music |
| air_conditioning_on | Turn on the AC |
| air_conditioning_off | Turn off the AC |

The seventh class, unknown, is used for unsupported inputs. The service rejects low-confidence, ambiguous and negated commands. The confidence cutoff (0.45) and top-two margin (0.12) are experimental, not calibrated safety thresholds. Whisper's English translation path can accept speech in other languages, but no multilingual accuracy has been measured and translations may be wrong.

## Architecture

```mermaid
flowchart LR
    A[5s local PCM WAV] --> B[Whisper base CPU INT8]
    B --> C[English transcript]
    T[Text command] --> C
    C --> D[all-MiniLM-L12-v2]
    D --> E[384-d embedding]
    E --> F[Logistic regression]
    F --> G[Supported or unknown]
    G --> H[Display-only response]
```

## Installation (Windows PowerShell)

Stop the previous services if RAM is limited. Open a new terminal and navigate to the root (existing repository).

```powershell
cd "C:\Users\varun\OneDrive\Desktop\Multi Model Driver Assistance"
git status --short
git switch drivesense-development
git pull --ff-only origin drivesense-development
cd voice-command-server
py -3.10 -m venv .venv
Set-ExecutionPolicy -Scope Process -ExecutionPolicy RemoteSigned
.\.venv\Scripts\Activate.ps1
python -m pip install --upgrade pip
python -m pip install torch==2.9.1 torchvision==0.24.1 --index-url https://download.pytorch.org/whl/cpu
python -m pip install -r requirements-local.txt
python -m pip check
```

The environment is separate from YOLO. First-use model downloads require an internet connection. Faster-whisper uses CPU INT8 inference and bundled PyAV audio decoding dependencies; no separate FFmpeg installation is required by this WAV-only pipeline.

## 1. Offline tests

```powershell
python -m unittest discover -s tests -v
```

Expected: 15 tests, OK. They test logic, bounded WAV parsing, API behavior and logistic regression training on synthetic vectors. They do not load real pretrained models, use actual microphone hardware, or establish accuracy.

## 2. Train the real text classifier

```powershell
python train_classifier.py
```

The script downloads the sentence embedding model on first use, trains multinomial logistic regression and evaluates it on 24 distinct held-out synthetic text examples. The 94 training examples include 54 commands inherited from the existing TrainingBERT notebook and 40 synthetic extensions (including unsupported commands). The 24 evaluation examples are synthetic paraphrases, not a broad independent speech benchmark.

The classifier coefficients and intercepts are saved as JSON rather than executable serialized model objects. The generated model and numerical evaluation report live under voice-command-server/artifacts/ and are excluded from Git. Actual metrics are printed when training finishes. A low score means we should improve data and calibrate rejection, not report a fabricated number.

## 3. Start the voice API

```powershell
python -m uvicorn app:app --host 127.0.0.1 --port 8002
```

Open http://127.0.0.1:8002/docs or http://127.0.0.1:8002/health. Successful health confirms the text classifier is ready; Whisper is lazy-loaded during the first audio request.

Test POST /predict:

```json
{"text":"Turn on the AC"}
```

Expected intent: air_conditioning_on; actual score depends on training. The output always has executed=false, including recognized commands.

Test an unsupported command such as "Open the garage door" and a negated command such as "Do not play music". Check that the service returns unknown, not a vehicle operation.

## 4. Microphone test (stationary)

Keep the voice server running. Open a second PowerShell terminal:

```powershell
cd "C:\Users\varun\OneDrive\Desktop\Multi Model Driver Assistance\voice-command-server"
Set-ExecutionPolicy -Scope Process -ExecutionPolicy RemoteSigned
.\.venv\Scripts\Activate.ps1
python mic_client.py
```

Type YES and speak one English command after the recording prompt. The client captures five seconds, sends the WAV to 127.0.0.1, then prints transcription, detected language, intent, rejection reason if relevant, score, and latency. First audio inference may take longer because it downloads Whisper base. The client can also list microphones using python mic_client.py --list-devices and select one with --device followed by its integer ID. To test a file directly, POST a 16-bit PCM WAV (8–48 kHz, mono/stereo, at most 12 seconds) to /audio in Swagger.

The service does not save microphone files. It is a local-only single-user demonstration without authentication. Do not expose it to a public network or use it while driving. Obtain consent before recording others. No generated response triggers hardware. Speech may be misrecognized; the rejection logic is heuristic and cannot guarantee rejection of all ambiguous commands.

## References

- Original commands: Voice Command Research/TrainingBERT.ipynb (team notebook; preserve attribution).
- Whisper CPU implementation and documentation: https://github.com/SYSTRAN/faster-whisper
- Embedding model: https://huggingface.co/sentence-transformers/all-MiniLM-L12-v2
- PyTorch CPU package reference: https://pytorch.org/get-started/previous-versions/

## Exit criteria

1. Install dependencies and run all 15 offline tests.
2. Train and record actual held-out text metrics.
3. Confirm /health and real text prediction.
4. Test actual microphone transcription with a supported command and an unsupported command while stationary.
5. Document actual results, limitations, and initial inference latency before integration with other modules.
