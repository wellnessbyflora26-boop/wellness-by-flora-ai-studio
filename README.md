# Wellness by Flora AI Video Studio

Private Android-friendly Progressive Web App for generating short videos from text prompts or a photo uploaded from the phone.

## What this app does

- Text-to-video and image-to-video using fal.ai queue API.
- One prompt box: use it for health-awareness videos, Nigerian hospital-drama scenes, or other creative videos.
- Choose 5, 10, or 15 second clips, vertical/landscape/square framing for text-to-video, and low-cost 480p output by default.
- Upload a JPG, PNG, or WebP photo from Android (up to 5 MB); the browser sends it to the private Worker, which forwards it to fal.
- Polls the cloud queue and displays the resulting MP4 URL.
- API key stays server-side in Cloudflare Worker secrets.

This is a video generator, not a screenplay-writing service. Each generation produces a short clip. Longer 1–3 minute dramas require multiple clips and a separate video-editing/stitching step; that feature is not included yet.

## Cloud architecture

Android Chrome/PWA → Cloudflare Worker (login + secure proxy) → fal.ai queue → generated MP4.

No local GPU or powerful laptop is required to use the deployed app.

## Current model defaults and cost

- Text: `minimax/h3-max-turbo/text-to-video`
- Image: `minimax/h3-max-turbo/image-to-video`
- Resolution: `480P`
- fal currently lists H3 Max Turbo at $0.025 per second at 480p. Approximate output costs: 5 sec = $0.125; 10 sec = $0.25; 15 sec = $0.375. Check fal's live pricing before each generation; prices can change and taxes/currency conversion may apply.

Model docs: https://fal.ai/models/minimax/h3-max-turbo/text-to-video/api and https://fal.ai/models/minimax/h3-max-turbo/image-to-video/api

## Deployment prerequisites

You need accounts with Cloudflare and fal.ai. The project cannot be made live until the owner creates these accounts and enters their own secrets. Never send API keys or passwords in chat.

1. Install Node.js in a trusted development environment, or use a cloud development environment.
2. Install Wrangler: `npm install -g wrangler`
3. From this folder run: `npx wrangler login`
4. Set secrets (Wrangler prompts for each value):
   - `npx wrangler secret put APP_PASSWORD` (choose a long unique password for your private app)
   - `npx wrangler secret put SESSION_SECRET` (use a random secret of at least 32 characters)
   - `npx wrangler secret put FAL_KEY` (paste the fal API key only into the secure Wrangler prompt)
5. Deploy: `npx wrangler deploy`
6. Open the resulting `workers.dev` URL on Android Chrome, sign in, then use Chrome menu → Install app / Add to Home screen.

## Important limitations

- Not deployed yet; no live URL exists until deployment.
- No provider key is configured yet.
- The image upload is sent as a base64 data URL through the Worker; 5 MB image cap is enforced. For larger uploads, add fal's signed storage upload flow.
- The current private login is a single shared password with a signed 14-day cookie. Add rate limiting and persistent generation/spend history before wider use.
- The generated video is hosted by fal and shown as a preview/download link. The app does not yet provide permanent private video storage, multi-clip stitching, captions, voiceover tracks, or episode MP4 assembly.
