# MeePic

Free photo editor for the web and phones, part of MeeBuilds. Layers, masks, 26 adjustments, 34 filters, brushes, retouch tools, text, shapes, selections, PSD and `.meepic` files, Google Drive save, offline PWA.

- Stack: Vite, TypeScript, Canvas2D, no UI framework. Firebase only for the shared MeeBuilds sign-in.
- Run: `npm ci && npm run dev`. Check: `npm run build`, `npm test`, then `npm run build && npx vite preview --port 4173` and `PW_ROOT=$(npm root -g) node scripts/e2e.mjs` (needs Playwright).
- Settings: `VITE_FIREBASE_APP_ID` overrides the Firebase web app id.
- Not built: CMYK, 16-bit, Lab, TIFF/HEIC decoding beyond what the browser does, perspective transform, magnetic lasso, patch tool, AI fill or background removal (Help menu links to MeeBG).
- Files you save to Google Drive go in a "MeePic" folder using the `drive.file` scope.
