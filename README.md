# Tinig — Free AI Text to Speech

Free text-to-speech website that runs entirely in the browser. No sign-up, no API token.

- **Tagalog AI voices** (4 styles) powered by Meta's open-source [MMS-TTS](https://huggingface.co/facebook/mms-tts-tgl) Tagalog model (CC-BY-NC 4.0, non-commercial).
- **English AI voices** (28 voices, US & UK) powered by the open-source [Kokoro-82M](https://huggingface.co/hexgrad/Kokoro-82M) model (Apache-2.0) via [kokoro-js](https://www.npmjs.com/package/kokoro-js). Generate and **download WAV** audio.
- **Microsoft Filipino voices** (Blessica, female; Angelo, male), the same voices the open-source [edge-tts](https://github.com/rany2/edge-tts) uses. They are made online through a small free Cloudflare Worker (`voice-helper/`), so text for these voices is sent to Microsoft. This uses Microsoft Edge's read-aloud service, which is unofficial and may change or stop working; Azure AI Speech is Microsoft's official, licensed service for the same voices.
- **Device voices** using the browser's built-in speech voices (many languages, play only).

Live site: https://ajcajandab-png.github.io/tinig-tts/
- No character limit — long text is generated in parts.
