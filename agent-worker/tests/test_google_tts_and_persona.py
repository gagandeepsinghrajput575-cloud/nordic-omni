"""Tests for Google Cloud TTS default routing and Anti-Drift Persona Shield."""

from __future__ import annotations

import pathlib
import sys
import unittest

WORKER_ROOT = pathlib.Path(__file__).resolve().parents[1]
if str(WORKER_ROOT) not in sys.path:
    sys.path.insert(0, str(WORKER_ROOT))

from config import load as load_config


class TestGoogleTtsAndPersona(unittest.TestCase):
    def test_google_tts_is_wired_as_primary_default_in_source(self) -> None:
        main_src = (WORKER_ROOT / "main.py").read_text(encoding="utf-8")
        cfg_src = (WORKER_ROOT / "config.py").read_text(encoding="utf-8")
        req_src = (WORKER_ROOT / "requirements.txt").read_text(encoding="utf-8")

        self.assertIn("da-DK-Chirp3-HD-Leda", cfg_src)
        self.assertIn("GOOGLE_APPLICATION_CREDENTIALS", cfg_src)
        self.assertIn("def _build_google_tts", main_src)
        self.assertIn("def _resolve_google_tts_voice", main_src)
        self.assertIn("livekit-plugins-google", req_src)
        # Preserve repair contract: azure & silero still imported on main thread
        self.assertIn("from livekit.plugins import azure, silero", main_src)

    def test_customer_agent_has_anti_drift_shield_and_optional_project_updates(self) -> None:
        src = (WORKER_ROOT / "agents" / "customer_agent.py").read_text(encoding="utf-8")
        self.assertIn("ANTI-DRIFT SHIELD", src)
        self.assertIn("DANISH LEGAL COMPLIANCE (SORT ARBEJDE & 2025 ASBEST)", src)
        self.assertIn("autoriseret asbestvirksomhed", src)
        self.assertIn("Name (untrusted caller metadata)", src)
        self.assertIn("SUBTLE OPTIONAL PROJECT UPDATES", src)
        self.assertIn("completely optional", src)


if __name__ == "__main__":
    unittest.main()
