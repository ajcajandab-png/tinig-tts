# Tinig voice helper

A tiny Cloudflare Worker that lets Tinig use Microsoft's Filipino voices
(fil-PH-BlessicaNeural and fil-PH-AngeloNeural), the same voices edge-tts uses.
Browsers can't connect to Microsoft's voice service directly, so the website sends
the text here, and the Worker returns an MP3.

Set up (free, all in a web browser):
1. Make a free Cloudflare account and create a Worker from the "Hello World" template, named `tinig-voices`.
2. Edit its code, replace everything with `worker.js` from this folder, and deploy.
3. Put the Worker's address (Tinig uses https://tinig-voices.ajcajandab.workers.dev/) into `MS_URL` in `index.html`.

Only requests from https://ajcajandab-png.github.io are accepted (see `ALLOWED_ORIGINS`).
Max 1,500 characters per request; Tinig splits long text into parts.
