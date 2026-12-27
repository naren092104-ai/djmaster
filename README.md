<div align="center">
<img width="1200" height="475" alt="GHBanner" src="https://ai.google.dev/static/site-assets/images/share-ais-513315318.png" />
</div>

# Run and deploy your AI Studio app

This contains everything you need to run your app locally.

View your app in AI Studio: https://ai.studio/apps/88cbd324-19fe-4582-b52d-0b45a0e2a60b

## Run Locally

**Prerequisites:**  Node.js


1. Install dependencies:
   `npm install`
2. Run the app:
   `npm run dev`

## Deploy to Cloudflare Pages

- Build command: `npm run build`
- Build output directory: `dist`
- The included `wrangler.toml` configures the Pages output directory.
- The audio library and custom folders are stored in the visitor's browser using IndexedDB; they are not shared across devices.
