#!/usr/bin/env python3
"""TeMates local speech-to-text bridge (faster-whisper, fully offline).

Usage:
  python asr_local.py --check --model small
  python asr_local.py --audio chunk.webm --model small --language zh

The script prints a single JSON object on stdout as its last line.
Install the optional dependency with:  pip install faster-whisper
"""

import argparse
import json
import os
import sys


def emit(payload):
    sys.stdout.write(json.dumps(payload, ensure_ascii=False) + "\n")
    sys.stdout.flush()


def main():
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8")
    if hasattr(sys.stderr, "reconfigure"):
        sys.stderr.reconfigure(encoding="utf-8")

    parser = argparse.ArgumentParser(description="TeMates local faster-whisper bridge")
    parser.add_argument("--audio", help="Path to an audio file (webm/opus, wav, mp3, m4a ...)")
    parser.add_argument("--model", default="small", help="faster-whisper model name or local path")
    parser.add_argument("--language", default="auto", help="Language code (zh, en ...) or 'auto'")
    parser.add_argument("--prompt", default="", help="Previous transcript text used as a continuity hint")
    parser.add_argument("--check", action="store_true", help="Only verify that faster-whisper is importable")
    args = parser.parse_args()

    try:
        from faster_whisper import WhisperModel  # type: ignore
    except Exception as exc:  # pragma: no cover - depends on local environment
        emit({"ok": False, "error": "No module named 'faster_whisper': %s" % exc})
        return 1

    if args.check:
        emit({"ok": True, "message": "本机 faster-whisper 已安装，模型 %s 将在首次转写时自动下载" % args.model})
        return 0

    if not args.audio or not os.path.isfile(args.audio):
        emit({"ok": False, "error": "audio file not found"})
        return 2

    try:
        device = os.environ.get("TEMATES_WHISPER_DEVICE", "cpu")
        compute_type = os.environ.get("TEMATES_WHISPER_COMPUTE", "int8")
        model = WhisperModel(args.model, device=device, compute_type=compute_type)
        language = None if args.language in ("", "auto", "Auto") else args.language
        segments, _info = model.transcribe(
            args.audio,
            language=language,
            vad_filter=True,
            beam_size=5,
            condition_on_previous_text=False,
            initial_prompt=args.prompt or None,
        )
        text = "".join(segment.text for segment in segments).strip()
        emit({"ok": True, "text": text})
        return 0
    except Exception as exc:  # pragma: no cover - depends on local environment
        emit({"ok": False, "error": str(exc)})
        return 1


if __name__ == "__main__":
    sys.exit(main())
